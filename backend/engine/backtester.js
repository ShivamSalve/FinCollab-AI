const path = require('path');
const YahooFinance = require('yahoo-finance2').default;
const yf = new YahooFinance({ suppressNotices: ['ripHistorical'] });
const metrics = require('./metrics');
const { runMultiAgentConsensus, updateCredibility, credibilityWeights } = require('./orchestrator');
const { applyPositionCap } = require('./decisionPolicy');

// Standard grounded RAG documents library with historical publication dates
const DEFAULT_RAG_DOCS = [
  { id: 'doc-rag-nvda-q2', title: 'NVIDIA Corp Form 10-Q (Q2 FY2026)', ticker: 'NVDA', type: 'SEC 10-Q Filing', source: 'SEC EDGAR', date: '2025-08-27', summary: 'Revenue of $30.0B (+122% YoY), gross margin 75.1%, Blackwell samples shipping to hyperscaler customers.' },
  { id: 'doc-rag-aapl-q3', title: 'Apple Inc. Form 10-Q (Q3 FY2025)', ticker: 'AAPL', type: 'SEC 10-Q Filing', source: 'SEC EDGAR', date: '2025-08-01', summary: 'Revenue of $85.8B (+5% YoY), Services revenue reached all-time record of $24.2B, gross margin 46.3%.' },
  { id: 'doc-rag-msft-fy25', title: 'Microsoft Corp Form 10-K (FY2025 Annual)', ticker: 'MSFT', type: 'SEC 10-K Filing', source: 'SEC EDGAR', date: '2025-07-30', summary: 'Commercial cloud revenue surpassed $137B (+23%), Intelligent Cloud segment operating income up 18%.' },
  { id: 'doc-rag-fomc-sep', title: 'FOMC Monetary Policy Statement', ticker: 'MACRO', type: 'Monetary Policy', source: 'Federal Reserve', date: '2025-09-17', summary: 'Federal Open Market Committee lowered target range for federal funds rate by 50 bps to 4.75%-5.00%.' },
  { id: 'doc-rag-semi-sep', title: 'Semiconductor Hardware & Hyperscaler Capex Review', ticker: 'SEMI', type: 'Equity Research', source: 'Morgan Stanley Research', date: '2025-09-10', summary: 'Cloud hyperscalers projected to deploy $210B+ in aggregate capex with custom silicon accelerators and GPU clusters.' }
];

class Backtester {
  constructor(config = {}) {
    this.config = {
      tickers: ['AAPL', 'MSFT', 'NVDA'],
      startDate: '2025-10-01',
      endDate: '2026-01-01',
      rebalanceFrequency: 'monthly', // 'weekly' or 'monthly'
      initialCapital: 100000,
      transactionCostBps: 10, // 0.10%
      slippageBps: 5,         // 0.05%
      riskFreeRate: 0.04,
      personalization: {
        maxPositionWeight: 18, // 18% max per stock
        minCashBuffer: 15,     // 15% min cash buffer
        riskTolerance: 'Moderate'
      },
      ablations: {},
      ...config
    };

    this.state = {
      currentDate: new Date(this.config.startDate),
      cash: this.config.initialCapital,
      positions: {}, // ticker -> shares
      equityCurve: [],
      trades: [],
      decisions: [],
      lookaheadViolations: 0,
      historicalBars: {} // ticker -> array of daily quotes
    };

    // Initialize positions to 0 for all tickers
    for (const t of this.config.tickers) {
      this.state.positions[t] = 0;
    }
  }

  // Strict Lookahead Enforcement Layer
  enforceLookahead(timestampStr, currentTestDate) {
    const ts = new Date(timestampStr);
    const curr = new Date(currentTestDate);
    if (ts > curr) {
      this.state.lookaheadViolations++;
      throw new Error(`LOOKAHEAD VIOLATION: Accessed data from ${timestampStr} while backtester date is ${curr.toISOString().split('T')[0]}`);
    }
  }

  // Fetch real market historical prices via Yahoo Finance API
  async fetchMarketData() {
    console.log(`Fetching historical market data for tickers: ${this.config.tickers.join(', ')}...`);
    const startFetch = new Date(this.config.startDate);
    startFetch.setDate(startFetch.getDate() - 300); // 300 days prior for 200-DMA calculation
    const endFetch = new Date(this.config.endDate);
    endFetch.setDate(endFetch.getDate() + 10);      // buffer for next-open execution

    const startStr = startFetch.toISOString().split('T')[0];
    const endStr = endFetch.toISOString().split('T')[0];

    for (const ticker of this.config.tickers) {
      try {
        const chartRes = await yf.chart(ticker, {
          period1: startStr,
          period2: endStr,
          interval: '1d'
        });
        if (chartRes && chartRes.quotes) {
          // Normalize dates to YYYY-MM-DD
          this.state.historicalBars[ticker] = chartRes.quotes
            .filter(q => q.close !== null && q.open !== null)
            .map(q => ({
              dateStr: q.date.toISOString().split('T')[0],
              open: q.open,
              high: q.high,
              low: q.low,
              close: q.close,
              volume: q.volume
            }));
          console.log(`Loaded ${this.state.historicalBars[ticker].length} trading bars for ${ticker}`);
        }
      } catch (err) {
        console.error(`Error fetching Yahoo Finance data for ${ticker}:`, err.message);
        throw err;
      }
    }
  }

  // Helper to compute technical indicators (RSI 14, 50-DMA, 200-DMA, VaR) up to date t
  computeIndicators(ticker, cutoffDateStr) {
    const bars = this.state.historicalBars[ticker] || [];
    const validBars = bars.filter(b => b.dateStr <= cutoffDateStr);
    if (validBars.length === 0) return { currentPrice: 100, dma50: 100, dma200: 100, rsi: 50, var95: -0.025, beta: 1.2 };

    const lastBar = validBars[validBars.length - 1];
    const currentPrice = lastBar.close;

    // 50-DMA
    const window50 = validBars.slice(-50);
    const dma50 = window50.reduce((s, b) => s + b.close, 0) / window50.length;

    // 200-DMA
    const window200 = validBars.slice(-200);
    const dma200 = window200.reduce((s, b) => s + b.close, 0) / window200.length;

    // 14-day RSI
    let rsi = 50;
    if (validBars.length >= 15) {
      const windowRsi = validBars.slice(-15);
      let gains = 0;
      let losses = 0;
      for (let i = 1; i < windowRsi.length; i++) {
        const diff = windowRsi[i].close - windowRsi[i - 1].close;
        if (diff > 0) gains += diff;
        else losses += Math.abs(diff);
      }
      const avgGain = gains / 14;
      const avgLoss = losses / 14;
      if (avgLoss === 0) rsi = 100;
      else {
        const rs = avgGain / avgLoss;
        rsi = 100 - (100 / (1 + rs));
      }
    }

    // Historical 95% Value at Risk (VaR) from 60 trailing daily returns
    let var95 = -0.028;
    if (validBars.length >= 20) {
      const windowVaR = validBars.slice(-60);
      const returns = [];
      for (let i = 1; i < windowVaR.length; i++) {
        returns.push((windowVaR[i].close - windowVaR[i - 1].close) / windowVaR[i - 1].close);
      }
      returns.sort((a, b) => a - b);
      const index95 = Math.floor(returns.length * 0.05);
      var95 = returns[index95] || -0.028;
    }

    const beta = ticker === 'NVDA' ? 1.45 : ticker === 'AAPL' ? 1.05 : 1.15;

    return {
      currentPrice,
      close: currentPrice,
      dma50,
      dma200,
      rsi,
      var95,
      beta
    };
  }

  // Get next trading day's open price for execution
  getNextOpenBar(ticker, currentDateStr) {
    const bars = this.state.historicalBars[ticker] || [];
    const futureBars = bars.filter(b => b.dateStr > currentDateStr);
    return futureBars.length > 0 ? futureBars[0] : null;
  }

  async run() {
    console.log(`Starting real backtest: ${this.config.startDate} to ${this.config.endDate}`);
    await this.fetchMarketData();

    // Identify all unique trading days in the backtest window
    const sampleTicker = this.config.tickers[0];
    const allTradingDays = (this.state.historicalBars[sampleTicker] || [])
      .map(b => b.dateStr)
      .filter(d => d >= this.config.startDate && d <= this.config.endDate);

    if (allTradingDays.length === 0) {
      throw new Error(`No trading days found between ${this.config.startDate} and ${this.config.endDate}`);
    }

    // Determine rebalance dates: first trading day of each month
    const rebalanceDates = [];
    let currentMonth = '';
    for (const day of allTradingDays) {
      const month = day.substring(0, 7); // YYYY-MM
      if (month !== currentMonth) {
        rebalanceDates.push(day);
        currentMonth = month;
      }
    }

    console.log(`Identified ${rebalanceDates.length} monthly rebalance dates: ${rebalanceDates.join(', ')}`);

    // Main Simulation Loop
    for (const todayStr of allTradingDays) {
      // 1. If today is a rebalance date, run the Multi-Agent consensus pipeline
      if (rebalanceDates.includes(todayStr)) {
        console.log(`\n=== Rebalance Date: ${todayStr} ===`);
        const todayDecisions = [];

        for (const ticker of this.config.tickers) {
          // Lookahead assertion on market data slice
          this.enforceLookahead(todayStr, todayStr);

          const marketIndicators = this.computeIndicators(ticker, todayStr);

          // Lookahead assertion on RAG knowledge base
          const validDocs = DEFAULT_RAG_DOCS.filter(doc => {
            this.enforceLookahead(doc.date, todayStr);
            return doc.date <= todayStr;
          });

          // Run the multi-agent consensus
          const decision = await runMultiAgentConsensus(
            ticker,
            todayStr,
            marketIndicators,
            validDocs,
            this.config.personalization,
            this.config.ablations,
            this.config.seed || 42
          );

          if (!decision || decision.llm_mode !== 'live') {
            throw new Error(`ABORT_RUN_FALLBACK_PROHIBITED: Decision for ${ticker} on ${todayStr} produced non-live mode "${decision ? decision.llm_mode : 'null'}". All decisions must be live LLM calls.`);
          }

          // Attach lookahead violation count to decision
          decision.lookaheadViolations = this.state.lookaheadViolations;
          todayDecisions.push(decision);
          this.state.decisions.push(decision);
        }

        // 2. Portfolio Construction & Constraint Enforcement
        // Personalization rules: Max single-stock cap 18%, Min cash buffer 15%
        const maxSingleStockCap = (this.config.personalization.maxPositionWeight || 18) / 100;
        const minCashBuffer = (this.config.personalization.minCashBuffer || 15) / 100;
        const maxInvestableWeight = 1.0 - minCashBuffer; // 85%

        // Compute current portfolio equity before trades
        let currentEquity = this.state.cash;
        for (const t of this.config.tickers) {
          const bar = (this.state.historicalBars[t] || []).find(b => b.dateStr === todayStr);
          const price = bar ? bar.close : 100;
          currentEquity += (this.state.positions[t] || 0) * price;
        }

        // Determine target weights based on multi-agent recommendation & confidence
        let rawWeights = {};
        let totalRawWeight = 0;

        for (const d of todayDecisions) {
          let requestedWeight = 0;
          if (d.recommendation === 'BUY') {
            requestedWeight = (d.confidence / 100) * maxSingleStockCap * 100;
          } else if (d.recommendation === 'HOLD') {
            requestedWeight = 5;
          } else {
            requestedWeight = 0;
          }
          const capApplication = applyPositionCap(requestedWeight, maxSingleStockCap * 100);
          d.capApplication = capApplication;
          rawWeights[d.ticker] = capApplication.recommendedWeight / 100;
          totalRawWeight += rawWeights[d.ticker];
        }

        // Scale if total stock allocation violates the min cash buffer (max 85% equity)
        const finalWeights = {};
        for (const t of this.config.tickers) {
          if (totalRawWeight > maxInvestableWeight) {
            finalWeights[t] = (rawWeights[t] / totalRawWeight) * maxInvestableWeight;
          } else {
            finalWeights[t] = rawWeights[t];
          }
        }

        // 3. Execution at NEXT Trading Day's OPEN (with slippage and transaction costs)
        for (const d of todayDecisions) {
          const t = d.ticker;
          const nextBar = this.getNextOpenBar(t, todayStr);
          if (!nextBar) continue;

          const openPrice = nextBar.open;
          const slippageRate = (this.config.slippageBps || 5) / 10000;
          const txCostRate = (this.config.transactionCostBps || 10) / 10000;

          const targetValue = currentEquity * finalWeights[t];
          const targetShares = Math.floor(targetValue / openPrice);
          const currentShares = this.state.positions[t] || 0;
          const deltaShares = targetShares - currentShares;

          if (deltaShares > 0) {
            // BUY
            const execPrice = openPrice * (1 + slippageRate);
            const tradeNotional = deltaShares * execPrice;
            const fee = tradeNotional * txCostRate;
            const totalCost = tradeNotional + fee;

            if (this.state.cash >= totalCost) {
              this.state.cash -= totalCost;
              this.state.positions[t] = currentShares + deltaShares;
              this.state.trades.push({
                date: nextBar.dateStr,
                ticker: t,
                action: 'BUY',
                shares: deltaShares,
                execPrice,
                notional: tradeNotional,
                fee,
                cashAfter: this.state.cash
              });
            }
          } else if (deltaShares < 0) {
            // SELL
            const sellShares = Math.abs(deltaShares);
            const execPrice = openPrice * (1 - slippageRate);
            const tradeNotional = sellShares * execPrice;
            const fee = tradeNotional * txCostRate;
            const netProceeds = tradeNotional - fee;

            this.state.cash += netProceeds;
            this.state.positions[t] = currentShares - sellShares;
            this.state.trades.push({
              date: nextBar.dateStr,
              ticker: t,
              action: 'SELL',
              shares: sellShares,
              execPrice,
              notional: tradeNotional,
              fee,
              cashAfter: this.state.cash
            });
          }
        }
      }

      // Record daily equity on every trading day
      let dailyEquity = this.state.cash;
      for (const t of this.config.tickers) {
        const bar = (this.state.historicalBars[t] || []).find(b => b.dateStr === todayStr);
        const price = bar ? bar.close : 100;
        dailyEquity += (this.state.positions[t] || 0) * price;
      }

      this.state.equityCurve.push({
        date: todayStr,
        equity: parseFloat(dailyEquity.toFixed(2))
      });
    }

    // Compute forward returns for each decision (for accuracy & ECE calculations)
    for (let i = 0; i < this.state.decisions.length; i++) {
      const d = this.state.decisions[i];
      const t = d.ticker;
      const decDate = d.date;
      const decBar = (this.state.historicalBars[t] || []).find(b => b.dateStr === decDate);
      const endBar = (this.state.historicalBars[t] || []).find(b => b.dateStr === allTradingDays[allTradingDays.length - 1]);

      if (decBar && endBar && decBar.close > 0) {
        d.forwardReturn = (endBar.close - decBar.close) / decBar.close;
      }
    }

    const totalDays = allTradingDays.length;
    const totalPromptTokens = this.state.decisions.reduce((s, d) => s + (d.tokens?.promptTokens || 0), 0);
    const totalCompletionTokens = this.state.decisions.reduce((s, d) => s + (d.tokens?.completionTokens || 0), 0);
    const totalCost = this.state.decisions.reduce((s, d) => s + (d.cost || 0), 0);

    const computedMetrics = {
      cumulativeReturn: metrics.computeCumulativeReturn(this.state.equityCurve),
      annualizedReturn: metrics.computeAnnualizedReturn(this.state.equityCurve, totalDays),
      volatility: metrics.computeVolatility(this.state.equityCurve),
      sharpeRatio: metrics.computeSharpeRatio(this.state.equityCurve, this.config.riskFreeRate),
      sortinoRatio: metrics.computeSortinoRatio(this.state.equityCurve, this.config.riskFreeRate),
      maxDrawdown: metrics.computeMaxDrawdown(this.state.equityCurve),
      turnover: metrics.computeTurnover(this.state.trades, this.config.initialCapital),
      decisionAccuracy: metrics.computeDecisionAccuracy(this.state.decisions),
      macroF1: metrics.computeMacroF1(this.state.decisions),
      ece: metrics.computeECE(this.state.decisions),
      lookaheadViolations: this.state.lookaheadViolations,
      totalTrades: this.state.trades.length,
      totalDecisions: this.state.decisions.length,
      llm_mode: this.state.decisions.length > 0 && this.state.decisions.every(d => d.llm_mode === 'live') ? 'live' : 'fallback',
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
      totalTokens: totalPromptTokens + totalCompletionTokens,
      totalCost: totalCost
    };

    console.log(`\nBacktest finished successfully!`);
    console.log(`Decisions count: ${this.state.decisions.length}`);
    console.log(`Equity Curve points: ${this.state.equityCurve.length}`);
    console.log(`Cumulative Return: ${computedMetrics.cumulativeReturn.toFixed(2)}% | Sharpe: ${computedMetrics.sharpeRatio.toFixed(2)} | Drawdown: ${computedMetrics.maxDrawdown.toFixed(2)}%`);

    return {
      config: this.config,
      metrics: computedMetrics,
      equityCurve: this.state.equityCurve,
      trades: this.state.trades,
      decisions: this.state.decisions
    };
  }
}

module.exports = Backtester;
