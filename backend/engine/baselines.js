const path = require('path');
const YahooFinance = require('yahoo-finance2').default;
const yf = new YahooFinance({ suppressNotices: ['ripHistorical'] });
const metrics = require('./metrics');
const { exportRun } = require('./exporter');

/**
 * Common helper to fetch historical bars for a set of tickers
 */
async function fetchBarsForTickers(tickers, startDate, endDate) {
  const startFetch = new Date(startDate);
  startFetch.setDate(startFetch.getDate() - 320); // 320 days buffer for 200-DMA
  const endFetch = new Date(endDate);
  endFetch.setDate(endFetch.getDate() + 10);

  const startStr = startFetch.toISOString().split('T')[0];
  const endStr = endFetch.toISOString().split('T')[0];
  const historicalBars = {};

  for (const ticker of tickers) {
    try {
      const res = await yf.chart(ticker, { period1: startStr, period2: endStr, interval: '1d' });
      if (res && res.quotes) {
        historicalBars[ticker] = res.quotes
          .filter(q => q.close !== null && q.open !== null)
          .map(q => ({
            dateStr: q.date.toISOString().split('T')[0],
            open: q.open,
            high: q.high,
            low: q.low,
            close: q.close,
            volume: q.volume
          }));
      }
    } catch (err) {
      console.error(`Failed to fetch Yahoo Finance bars for ${ticker}:`, err.message);
      throw err;
    }
  }

  return historicalBars;
}

/**
 * 1. SPY Buy & Hold Benchmark
 */
async function runSpyBaseline(baseConfig = {}) {
  const config = {
    tickers: ['SPY'],
    startDate: '2025-10-01',
    endDate: '2026-01-01',
    initialCapital: 100000,
    transactionCostBps: 10,
    slippageBps: 5,
    riskFreeRate: 0.04,
    ...baseConfig
  };

  console.log(`\n>>> Running Baseline: SPY Buy & Hold (${config.startDate} to ${config.endDate})`);
  const bars = await fetchBarsForTickers(['SPY'], config.startDate, config.endDate);
  const spyBars = bars['SPY'] || [];

  const tradingDays = spyBars
    .map(b => b.dateStr)
    .filter(d => d >= config.startDate && d <= config.endDate);

  if (tradingDays.length === 0) throw new Error('No SPY trading days in window');

  let cash = config.initialCapital;
  let shares = 0;
  const trades = [];
  const decisions = [];
  const equityCurve = [];

  // Buy on Day 1 at open
  const day1Bar = spyBars.find(b => b.dateStr === tradingDays[0]);
  const execPrice = day1Bar.open * (1 + (config.slippageBps / 10000));
  const feeRate = config.transactionCostBps / 10000;
  shares = Math.floor(cash / (execPrice * (1 + feeRate)));
  const notional = shares * execPrice;
  const fee = notional * feeRate;
  cash -= (notional + fee);

  trades.push({
    date: tradingDays[0],
    ticker: 'SPY',
    action: 'BUY',
    shares,
    execPrice,
    notional,
    fee,
    cashAfter: cash
  });

  decisions.push({
    date: tradingDays[0],
    ticker: 'SPY',
    recommendation: 'BUY',
    confidence: 100,
    rationale: 'Benchmark Buy & Hold: allocate 100% portfolio capital to SPY ETF at inception.',
    specialistOutputs: { baseline: 'SPY_buy_and_hold' },
    supervisorAudit: { strategy: 'SPY_buy_and_hold', lookaheadViolations: 0 },
    citations: [],
    forwardReturn: (spyBars.find(b => b.dateStr === tradingDays[tradingDays.length - 1]).close - day1Bar.close) / day1Bar.close
  });

  for (const day of tradingDays) {
    const bar = spyBars.find(b => b.dateStr === day);
    const eq = cash + (shares * (bar ? bar.close : execPrice));
    equityCurve.push({ date: day, equity: parseFloat(eq.toFixed(2)) });
  }

  const computedMetrics = {
    cumulativeReturn: metrics.computeCumulativeReturn(equityCurve),
    annualizedReturn: metrics.computeAnnualizedReturn(equityCurve, tradingDays.length),
    volatility: metrics.computeVolatility(equityCurve),
    sharpeRatio: metrics.computeSharpeRatio(equityCurve, config.riskFreeRate),
    sortinoRatio: metrics.computeSortinoRatio(equityCurve, config.riskFreeRate),
    maxDrawdown: metrics.computeMaxDrawdown(equityCurve),
    turnover: metrics.computeTurnover(trades, config.initialCapital),
    decisionAccuracy: null,
    macroF1: null,
    ece: null,
    lookaheadViolations: 0,
    totalTrades: trades.length,
    totalDecisions: decisions.length
  };

  const runResult = {
    scenarioName: 'spy_buy_and_hold',
    config,
    metrics: computedMetrics,
    equityCurve,
    trades,
    decisions
  };

  const exportPath = exportRun(runResult);
  console.log(`SPY Baseline exported. Cumulative Return: ${computedMetrics.cumulativeReturn.toFixed(2)}%, Sharpe: ${computedMetrics.sharpeRatio.toFixed(2)}`);
  return runResult;
}

/**
 * 2. Equal-Weight Baseline
 */
async function runEqualWeightBaseline(baseConfig = {}) {
  const config = {
    tickers: ['AAPL', 'MSFT', 'NVDA'],
    startDate: '2025-10-01',
    endDate: '2026-01-01',
    rebalanceFrequency: 'monthly',
    initialCapital: 100000,
    transactionCostBps: 10,
    slippageBps: 5,
    riskFreeRate: 0.04,
    ...baseConfig
  };

  console.log(`\n>>> Running Baseline: Equal-Weight Portfolio (${config.tickers.join(', ')})`);
  const bars = await fetchBarsForTickers(config.tickers, config.startDate, config.endDate);
  const sampleTicker = config.tickers[0];
  const tradingDays = (bars[sampleTicker] || [])
    .map(b => b.dateStr)
    .filter(d => d >= config.startDate && d <= config.endDate);

  const rebalanceDates = [];
  let currentMonth = '';
  for (const day of tradingDays) {
    const month = day.substring(0, 7);
    if (month !== currentMonth) {
      rebalanceDates.push(day);
      currentMonth = month;
    }
  }

  let cash = config.initialCapital;
  const positions = {};
  for (const t of config.tickers) positions[t] = 0;
  const trades = [];
  const decisions = [];
  const equityCurve = [];
  const targetWeightPerStock = 1.0 / config.tickers.length;

  for (const today of tradingDays) {
    if (rebalanceDates.includes(today)) {
      // Portfolio equity
      let eqNow = cash;
      for (const t of config.tickers) {
        const bar = (bars[t] || []).find(b => b.dateStr === today);
        eqNow += (positions[t] || 0) * (bar ? bar.close : 100);
      }

      for (const t of config.tickers) {
        const futureBars = (bars[t] || []).filter(b => b.dateStr > today);
        if (futureBars.length === 0) continue;
        const nextBar = futureBars[0];

        const targetVal = eqNow * targetWeightPerStock;
        const execPrice = nextBar.open * (1 + (config.slippageBps / 10000));
        const feeRate = config.transactionCostBps / 10000;
        const targetShares = Math.floor(targetVal / execPrice);
        const delta = targetShares - (positions[t] || 0);

        if (delta > 0) {
          const cost = delta * execPrice * (1 + feeRate);
          if (cash >= cost) {
            cash -= cost;
            positions[t] += delta;
            trades.push({ date: nextBar.dateStr, ticker: t, action: 'BUY', shares: delta, execPrice, notional: delta * execPrice, fee: delta * execPrice * feeRate, cashAfter: cash });
          }
        } else if (delta < 0) {
          const sellS = Math.abs(delta);
          const proceeds = sellS * nextBar.open * (1 - (config.slippageBps / 10000)) * (1 - feeRate);
          cash += proceeds;
          positions[t] -= sellS;
          trades.push({ date: nextBar.dateStr, ticker: t, action: 'SELL', shares: sellS, execPrice: nextBar.open, notional: sellS * nextBar.open, fee: sellS * nextBar.open * feeRate, cashAfter: cash });
        }

        const endBar = (bars[t] || []).find(b => b.dateStr === tradingDays[tradingDays.length - 1]);
        const curBar = (bars[t] || []).find(b => b.dateStr === today);
        decisions.push({
          date: today,
          ticker: t,
          recommendation: 'BUY',
          confidence: 100,
          rationale: `Equal-weight baseline rebalancing to ${(targetWeightPerStock * 100).toFixed(1)}% target allocation.`,
          specialistOutputs: { strategy: 'equal_weight', targetWeight: targetWeightPerStock },
          supervisorAudit: { lookaheadViolations: 0 },
          citations: [],
          forwardReturn: curBar && endBar ? (endBar.close - curBar.close) / curBar.close : 0
        });
      }
    }

    let dailyEq = cash;
    for (const t of config.tickers) {
      const b = (bars[t] || []).find(bar => bar.dateStr === today);
      dailyEq += (positions[t] || 0) * (b ? b.close : 100);
    }
    equityCurve.push({ date: today, equity: parseFloat(dailyEq.toFixed(2)) });
  }

  const computedMetrics = {
    cumulativeReturn: metrics.computeCumulativeReturn(equityCurve),
    annualizedReturn: metrics.computeAnnualizedReturn(equityCurve, tradingDays.length),
    volatility: metrics.computeVolatility(equityCurve),
    sharpeRatio: metrics.computeSharpeRatio(equityCurve, config.riskFreeRate),
    sortinoRatio: metrics.computeSortinoRatio(equityCurve, config.riskFreeRate),
    maxDrawdown: metrics.computeMaxDrawdown(equityCurve),
    turnover: metrics.computeTurnover(trades, config.initialCapital),
    decisionAccuracy: metrics.computeDecisionAccuracy(decisions),
    macroF1: metrics.computeMacroF1(decisions),
    ece: metrics.computeECE(decisions),
    lookaheadViolations: 0,
    totalTrades: trades.length,
    totalDecisions: decisions.length
  };

  const runResult = {
    scenarioName: 'equal_weight',
    config,
    metrics: computedMetrics,
    equityCurve,
    trades,
    decisions
  };

  exportRun(runResult);
  console.log(`Equal-Weight Baseline exported. Return: ${computedMetrics.cumulativeReturn.toFixed(2)}%, Sharpe: ${computedMetrics.sharpeRatio.toFixed(2)}`);
  return runResult;
}

/**
 * 3. SMA 50/200 Crossover Baseline
 */
async function runSmaBaseline(baseConfig = {}) {
  const config = {
    tickers: ['AAPL', 'MSFT', 'NVDA'],
    startDate: '2025-10-01',
    endDate: '2026-01-01',
    rebalanceFrequency: 'monthly',
    initialCapital: 100000,
    transactionCostBps: 10,
    slippageBps: 5,
    riskFreeRate: 0.04,
    ...baseConfig
  };

  console.log(`\n>>> Running Baseline: SMA 50/200 Crossover (${config.tickers.join(', ')})`);
  const bars = await fetchBarsForTickers(config.tickers, config.startDate, config.endDate);
  const sampleTicker = config.tickers[0];
  const tradingDays = (bars[sampleTicker] || [])
    .map(b => b.dateStr)
    .filter(d => d >= config.startDate && d <= config.endDate);

  const rebalanceDates = [];
  let currentMonth = '';
  for (const day of tradingDays) {
    const month = day.substring(0, 7);
    if (month !== currentMonth) {
      rebalanceDates.push(day);
      currentMonth = month;
    }
  }

  let cash = config.initialCapital;
  const positions = {};
  for (const t of config.tickers) positions[t] = 0;
  const trades = [];
  const decisions = [];
  const equityCurve = [];
  const maxAllocPerStock = 1.0 / config.tickers.length;

  for (const today of tradingDays) {
    if (rebalanceDates.includes(today)) {
      let eqNow = cash;
      for (const t of config.tickers) {
        const bar = (bars[t] || []).find(b => b.dateStr === today);
        eqNow += (positions[t] || 0) * (bar ? bar.close : 100);
      }

      for (const t of config.tickers) {
        const tBars = (bars[t] || []).filter(b => b.dateStr <= today);
        const dma50 = tBars.slice(-50).reduce((s, b) => s + b.close, 0) / Math.min(50, tBars.length);
        const dma200 = tBars.slice(-200).reduce((s, b) => s + b.close, 0) / Math.min(200, tBars.length);

        const isBullish = dma50 >= dma200; // Golden cross condition
        const targetWeight = isBullish ? maxAllocPerStock : 0.0;

        const futureBars = (bars[t] || []).filter(b => b.dateStr > today);
        if (futureBars.length === 0) continue;
        const nextBar = futureBars[0];

        const targetVal = eqNow * targetWeight;
        const execPrice = nextBar.open * (1 + (config.slippageBps / 10000));
        const feeRate = config.transactionCostBps / 10000;
        const targetShares = Math.floor(targetVal / execPrice);
        const delta = targetShares - (positions[t] || 0);

        if (delta > 0) {
          const cost = delta * execPrice * (1 + feeRate);
          if (cash >= cost) {
            cash -= cost;
            positions[t] += delta;
            trades.push({ date: nextBar.dateStr, ticker: t, action: 'BUY', shares: delta, execPrice, notional: delta * execPrice, fee: delta * execPrice * feeRate, cashAfter: cash });
          }
        } else if (delta < 0) {
          const sellS = Math.abs(delta);
          const proceeds = sellS * nextBar.open * (1 - (config.slippageBps / 10000)) * (1 - feeRate);
          cash += proceeds;
          positions[t] -= sellS;
          trades.push({ date: nextBar.dateStr, ticker: t, action: 'SELL', shares: sellS, execPrice: nextBar.open, notional: sellS * nextBar.open, fee: sellS * nextBar.open * feeRate, cashAfter: cash });
        }

        const endBar = (bars[t] || []).find(b => b.dateStr === tradingDays[tradingDays.length - 1]);
        const curBar = (bars[t] || []).find(b => b.dateStr === today);
        decisions.push({
          date: today,
          ticker: t,
          recommendation: isBullish ? 'BUY' : 'SELL',
          confidence: 75,
          rationale: `SMA 50/200 Crossover: 50-DMA ($${dma50.toFixed(2)}) ${isBullish ? '>=' : '<'} 200-DMA ($${dma200.toFixed(2)}). Verdict: ${isBullish ? 'BUY' : 'SELL'}.`,
          specialistOutputs: { strategy: 'sma_crossover', dma50: dma50.toFixed(2), dma200: dma200.toFixed(2) },
          supervisorAudit: { lookaheadViolations: 0 },
          citations: [],
          forwardReturn: curBar && endBar ? (endBar.close - curBar.close) / curBar.close : 0
        });
      }
    }

    let dailyEq = cash;
    for (const t of config.tickers) {
      const b = (bars[t] || []).find(bar => bar.dateStr === today);
      dailyEq += (positions[t] || 0) * (b ? b.close : 100);
    }
    equityCurve.push({ date: today, equity: parseFloat(dailyEq.toFixed(2)) });
  }

  const computedMetrics = {
    cumulativeReturn: metrics.computeCumulativeReturn(equityCurve),
    annualizedReturn: metrics.computeAnnualizedReturn(equityCurve, tradingDays.length),
    volatility: metrics.computeVolatility(equityCurve),
    sharpeRatio: metrics.computeSharpeRatio(equityCurve, config.riskFreeRate),
    sortinoRatio: metrics.computeSortinoRatio(equityCurve, config.riskFreeRate),
    maxDrawdown: metrics.computeMaxDrawdown(equityCurve),
    turnover: metrics.computeTurnover(trades, config.initialCapital),
    decisionAccuracy: metrics.computeDecisionAccuracy(decisions),
    macroF1: metrics.computeMacroF1(decisions),
    ece: metrics.computeECE(decisions),
    lookaheadViolations: 0,
    totalTrades: trades.length,
    totalDecisions: decisions.length
  };

  const runResult = {
    scenarioName: 'sma_crossover',
    config,
    metrics: computedMetrics,
    equityCurve,
    trades,
    decisions
  };

  exportRun(runResult);
  console.log(`SMA Baseline exported. Return: ${computedMetrics.cumulativeReturn.toFixed(2)}%, Sharpe: ${computedMetrics.sharpeRatio.toFixed(2)}`);
  return runResult;
}

/**
 * 4. RSI 14 (30/70) Momentum Baseline
 */
async function runRsiBaseline(baseConfig = {}) {
  const config = {
    tickers: ['AAPL', 'MSFT', 'NVDA'],
    startDate: '2025-10-01',
    endDate: '2026-01-01',
    rebalanceFrequency: 'monthly',
    initialCapital: 100000,
    transactionCostBps: 10,
    slippageBps: 5,
    riskFreeRate: 0.04,
    ...baseConfig
  };

  console.log(`\n>>> Running Baseline: RSI 14 (30/70) Momentum (${config.tickers.join(', ')})`);
  const bars = await fetchBarsForTickers(config.tickers, config.startDate, config.endDate);
  const sampleTicker = config.tickers[0];
  const tradingDays = (bars[sampleTicker] || [])
    .map(b => b.dateStr)
    .filter(d => d >= config.startDate && d <= config.endDate);

  const rebalanceDates = [];
  let currentMonth = '';
  for (const day of tradingDays) {
    const month = day.substring(0, 7);
    if (month !== currentMonth) {
      rebalanceDates.push(day);
      currentMonth = month;
    }
  }

  let cash = config.initialCapital;
  const positions = {};
  for (const t of config.tickers) positions[t] = 0;
  const trades = [];
  const decisions = [];
  const equityCurve = [];
  const maxAllocPerStock = 1.0 / config.tickers.length;

  for (const today of tradingDays) {
    if (rebalanceDates.includes(today)) {
      let eqNow = cash;
      for (const t of config.tickers) {
        const bar = (bars[t] || []).find(b => b.dateStr === today);
        eqNow += (positions[t] || 0) * (bar ? bar.close : 100);
      }

      for (const t of config.tickers) {
        const tBars = (bars[t] || []).filter(b => b.dateStr <= today);
        let rsi = 50;
        if (tBars.length >= 15) {
          const windowRsi = tBars.slice(-15);
          let gains = 0, losses = 0;
          for (let i = 1; i < windowRsi.length; i++) {
            const diff = windowRsi[i].close - windowRsi[i - 1].close;
            if (diff > 0) gains += diff;
            else losses += Math.abs(diff);
          }
          const rs = (gains / 14) / Math.max(0.0001, (losses / 14));
          rsi = 100 - (100 / (1 + rs));
        }

        let recommendation = 'HOLD';
        let targetWeight = positions[t] > 0 ? maxAllocPerStock : 0.0;

        if (rsi < 30) {
          recommendation = 'BUY'; // Oversold momentum bounce
          targetWeight = maxAllocPerStock;
        } else if (rsi > 70) {
          recommendation = 'SELL'; // Overbought take-profit
          targetWeight = 0.0;
        }

        const futureBars = (bars[t] || []).filter(b => b.dateStr > today);
        if (futureBars.length === 0) continue;
        const nextBar = futureBars[0];

        const targetVal = eqNow * targetWeight;
        const execPrice = nextBar.open * (1 + (config.slippageBps / 10000));
        const feeRate = config.transactionCostBps / 10000;
        const targetShares = Math.floor(targetVal / execPrice);
        const delta = targetShares - (positions[t] || 0);

        if (delta > 0) {
          const cost = delta * execPrice * (1 + feeRate);
          if (cash >= cost) {
            cash -= cost;
            positions[t] += delta;
            trades.push({ date: nextBar.dateStr, ticker: t, action: 'BUY', shares: delta, execPrice, notional: delta * execPrice, fee: delta * execPrice * feeRate, cashAfter: cash });
          }
        } else if (delta < 0) {
          const sellS = Math.abs(delta);
          const proceeds = sellS * nextBar.open * (1 - (config.slippageBps / 10000)) * (1 - feeRate);
          cash += proceeds;
          positions[t] -= sellS;
          trades.push({ date: nextBar.dateStr, ticker: t, action: 'SELL', shares: sellS, execPrice: nextBar.open, notional: sellS * nextBar.open, fee: sellS * nextBar.open * feeRate, cashAfter: cash });
        }

        const endBar = (bars[t] || []).find(b => b.dateStr === tradingDays[tradingDays.length - 1]);
        const curBar = (bars[t] || []).find(b => b.dateStr === today);
        decisions.push({
          date: today,
          ticker: t,
          recommendation,
          confidence: 70,
          rationale: `RSI 14 Strategy: RSI is ${rsi.toFixed(1)}. Stance: ${recommendation}.`,
          specialistOutputs: { strategy: 'rsi_momentum', rsi: rsi.toFixed(1) },
          supervisorAudit: { lookaheadViolations: 0 },
          citations: [],
          forwardReturn: curBar && endBar ? (endBar.close - curBar.close) / curBar.close : 0
        });
      }
    }

    let dailyEq = cash;
    for (const t of config.tickers) {
      const b = (bars[t] || []).find(bar => bar.dateStr === today);
      dailyEq += (positions[t] || 0) * (b ? b.close : 100);
    }
    equityCurve.push({ date: today, equity: parseFloat(dailyEq.toFixed(2)) });
  }

  const computedMetrics = {
    cumulativeReturn: metrics.computeCumulativeReturn(equityCurve),
    annualizedReturn: metrics.computeAnnualizedReturn(equityCurve, tradingDays.length),
    volatility: metrics.computeVolatility(equityCurve),
    sharpeRatio: metrics.computeSharpeRatio(equityCurve, config.riskFreeRate),
    sortinoRatio: metrics.computeSortinoRatio(equityCurve, config.riskFreeRate),
    maxDrawdown: metrics.computeMaxDrawdown(equityCurve),
    turnover: metrics.computeTurnover(trades, config.initialCapital),
    decisionAccuracy: metrics.computeDecisionAccuracy(decisions),
    macroF1: metrics.computeMacroF1(decisions),
    ece: metrics.computeECE(decisions),
    lookaheadViolations: 0,
    totalTrades: trades.length,
    totalDecisions: decisions.length
  };

  const runResult = {
    scenarioName: 'rsi_momentum',
    config,
    metrics: computedMetrics,
    equityCurve,
    trades,
    decisions
  };

  exportRun(runResult);
  console.log(`RSI Baseline exported. Return: ${computedMetrics.cumulativeReturn.toFixed(2)}%, Sharpe: ${computedMetrics.sharpeRatio.toFixed(2)}`);
  return runResult;
}

function combineSmaRsiSignals(sma50, sma200, rsi14) {
  if (![sma50, sma200, rsi14].every(Number.isFinite)) {
    throw new RangeError('SMA and RSI inputs must be finite numbers');
  }
  const smaSignal = sma50 >= sma200 ? 'BUY' : 'SELL';
  const rsiSignal = rsi14 < 30 ? 'BUY' : rsi14 > 70 ? 'SELL' : 'HOLD';
  return {
    smaSignal,
    rsiSignal,
    recommendation: smaSignal === rsiSignal ? smaSignal : 'HOLD'
  };
}

async function runSmaRsiBaseline(baseConfig = {}) {
  const config = {
    tickers: ['AAPL', 'MSFT', 'NVDA'],
    startDate: '2025-10-01',
    endDate: '2026-01-01',
    rebalanceFrequency: 'monthly',
    initialCapital: 100000,
    transactionCostBps: 10,
    slippageBps: 5,
    riskFreeRate: 0.04,
    ...baseConfig
  };
  const bars = await fetchBarsForTickers(config.tickers, config.startDate, config.endDate);
  const tradingDays = (bars[config.tickers[0]] || [])
    .map(bar => bar.dateStr)
    .filter(date => date >= config.startDate && date <= config.endDate);
  if (!tradingDays.length) throw new Error('No trading days found for SMA + RSI-14 baseline');

  const rebalanceDates = [];
  let currentMonth = '';
  for (const date of tradingDays) {
    const month = date.slice(0, 7);
    if (month !== currentMonth) {
      rebalanceDates.push(date);
      currentMonth = month;
    }
  }

  let cash = config.initialCapital;
  const positions = Object.fromEntries(config.tickers.map(ticker => [ticker, 0]));
  const trades = [];
  const decisions = [];
  const equityCurve = [];
  const targetWeightPerStock = 1 / config.tickers.length;
  const feeRate = config.transactionCostBps / 10000;
  const slippageRate = config.slippageBps / 10000;

  for (const today of tradingDays) {
    if (rebalanceDates.includes(today)) {
      let equity = cash;
      for (const ticker of config.tickers) {
        const bar = bars[ticker].find(item => item.dateStr === today);
        equity += positions[ticker] * (bar ? bar.close : 100);
      }

      for (const ticker of config.tickers) {
        const history = bars[ticker].filter(bar => bar.dateStr <= today);
        const closes = history.map(bar => bar.close);
        const sma50 = closes.slice(-50).reduce((sum, close) => sum + close, 0) / Math.min(50, closes.length);
        const sma200 = closes.slice(-200).reduce((sum, close) => sum + close, 0) / Math.min(200, closes.length);
        const recentCloses = closes.slice(-15);
        let rsi14 = 50;
        if (recentCloses.length === 15) {
          let gains = 0;
          let losses = 0;
          for (let index = 1; index < recentCloses.length; index++) {
            const change = recentCloses[index] - recentCloses[index - 1];
            if (change > 0) gains += change;
            else losses += Math.abs(change);
          }
          const averageLoss = losses / 14;
          rsi14 = averageLoss === 0 ? 100 : 100 - (100 / (1 + (gains / 14) / averageLoss));
        }

        const { smaSignal, rsiSignal, recommendation } = combineSmaRsiSignals(sma50, sma200, rsi14);
        const currentBar = history[history.length - 1];
        const nextBar = bars[ticker].find(bar => bar.dateStr > today);

        if (nextBar) {
          const targetShares = recommendation === 'BUY'
            ? Math.floor((equity * targetWeightPerStock) / (nextBar.open * (1 + slippageRate)))
            : recommendation === 'SELL' ? 0 : positions[ticker];
          const delta = targetShares - positions[ticker];
          if (delta > 0) {
            const executionPrice = nextBar.open * (1 + slippageRate);
            const notional = delta * executionPrice;
            const fee = notional * feeRate;
            if (cash >= notional + fee) {
              cash -= notional + fee;
              positions[ticker] += delta;
              trades.push({ date: nextBar.dateStr, ticker, action: 'BUY', shares: delta, execPrice: executionPrice, notional, fee, cashAfter: cash });
            }
          } else if (delta < 0) {
            const shares = Math.abs(delta);
            const executionPrice = nextBar.open * (1 - slippageRate);
            const notional = shares * executionPrice;
            const fee = notional * feeRate;
            cash += notional - fee;
            positions[ticker] -= shares;
            trades.push({ date: nextBar.dateStr, ticker, action: 'SELL', shares, execPrice: executionPrice, notional, fee, cashAfter: cash });
          }
        }

        const endBar = bars[ticker].find(bar => bar.dateStr === tradingDays[tradingDays.length - 1]);
        decisions.push({
          date: today,
          ticker,
          recommendation,
          specialistOutputs: { strategy: 'sma_rsi_combined', sma50, sma200, rsi14, smaSignal, rsiSignal },
          forwardReturn: currentBar && endBar && currentBar.close > 0
            ? (endBar.close - currentBar.close) / currentBar.close
            : null
        });
      }
    }

    let dailyEquity = cash;
    for (const ticker of config.tickers) {
      const bar = bars[ticker].find(item => item.dateStr === today);
      dailyEquity += positions[ticker] * (bar ? bar.close : 100);
    }
    equityCurve.push({ date: today, equity: Number(dailyEquity.toFixed(2)) });
  }

  const computedMetrics = {
    cumulativeReturn: metrics.computeCumulativeReturn(equityCurve),
    annualizedReturn: metrics.computeAnnualizedReturn(equityCurve, tradingDays.length),
    volatility: metrics.computeVolatility(equityCurve),
    sharpeRatio: metrics.computeSharpeRatio(equityCurve, config.riskFreeRate),
    sortinoRatio: metrics.computeSortinoRatio(equityCurve, config.riskFreeRate),
    maxDrawdown: metrics.computeMaxDrawdown(equityCurve),
    turnover: metrics.computeTurnover(trades, config.initialCapital),
    decisionAccuracy: metrics.computeDecisionAccuracy(decisions),
    macroF1: metrics.computeMacroF1(decisions),
    ece: metrics.computeECE(decisions),
    lookaheadViolations: 0,
    totalTrades: trades.length,
    totalDecisions: decisions.length
  };
  const runResult = {
    scenarioName: 'sma_rsi_combined',
    config,
    metrics: computedMetrics,
    equityCurve,
    trades,
    decisions
  };
  exportRun(runResult);
  return runResult;
}

/**
 * Runs all 4 baselines sequentially
 */
async function runAllBaselines(config = {}) {
  console.log('================================================================');
  console.log('EXECUTING QUANTITATIVE BASELINES (NO LLM REQUIRED)');
  console.log('================================================================');

  const spyRes = await runSpyBaseline(config);
  const eqRes = await runEqualWeightBaseline(config);
  const smaRes = await runSmaBaseline(config);
  const rsiRes = await runRsiBaseline(config);

  console.log('\n================================================================');
  console.log('ALL 4 BASELINES COMPLETED SUCCESSFULLY');
  console.log('================================================================\n');

  return { spyRes, eqRes, smaRes, rsiRes };
}

module.exports = {
  runSpyBaseline,
  runEqualWeightBaseline,
  runSmaBaseline,
  runRsiBaseline,
  combineSmaRsiSignals,
  runSmaRsiBaseline,
  runAllBaselines
};

if (require.main === module) {
  runAllBaselines().catch(console.error);
}
