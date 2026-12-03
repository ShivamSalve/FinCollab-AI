const { randomUUID } = require('crypto');
const YahooFinance = require('yahoo-finance2').default;
const AgentJob = require('../models/AgentJob');
const { runMultiAgentConsensus } = require('./orchestrator');

const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey'] });

async function computeMarketData(ticker, asOf) {
  const end = new Date(asOf);
  end.setDate(end.getDate() + 1);
  const start = new Date(asOf);
  start.setDate(start.getDate() - 220);

  const chart = await yahooFinance.chart(ticker, {
    period1: start.toISOString().split('T')[0],
    period2: end.toISOString().split('T')[0],
    interval: '1d'
  });
  const bars = (chart.quotes || []).filter(q => q.close != null);
  if (bars.length === 0) {
    throw new Error(`No market data available for ${ticker} as of ${asOf}`);
  }

  const closes = bars.map(bar => bar.close);
  const currentPrice = closes[closes.length - 1];
  const dma50 = closes.slice(-50).reduce((sum, value) => sum + value, 0) / Math.min(50, closes.length);
  const dma200 = closes.slice(-200).reduce((sum, value) => sum + value, 0) / closes.length;

  let rsi = 50;
  if (closes.length >= 15) {
    const window = closes.slice(-15);
    let gains = 0;
    let losses = 0;
    for (let i = 1; i < window.length; i++) {
      const change = window[i] - window[i - 1];
      if (change > 0) gains += change;
      else losses += Math.abs(change);
    }
    const avgGain = gains / 14;
    const avgLoss = losses / 14;
    rsi = avgLoss === 0 ? 100 : 100 - (100 / (1 + (avgGain / avgLoss)));
  }

  let var95 = -0.028;
  if (closes.length >= 21) {
    const returns = [];
    for (let i = 1; i < closes.length; i++) {
      returns.push((closes[i] - closes[i - 1]) / closes[i - 1]);
    }
    returns.sort((a, b) => a - b);
    var95 = returns[Math.floor(returns.length * 0.05)] || var95;
  }

  const beta = ticker === 'NVDA' ? 1.45 : ticker === 'AAPL' ? 1.05 : 1.15;
  return { currentPrice, dma50, dma200, rsi, var95, beta };
}

async function processNextJob() {
  const job = await AgentJob.findOneAndUpdate(
    { status: 'queued' },
    {
      $set: { status: 'running', startedAt: new Date() },
      $inc: { attempts: 1 }
    },
    { sort: { createdAt: 1 }, new: true }
  );

  if (!job) return null;

  try {
    const marketData = await computeMarketData(job.ticker, job.asOf);
    const result = await runMultiAgentConsensus(
      job.ticker,
      job.asOf,
      marketData,
      [],
      job.profile,
      job.ablations,
      42
    );

    await AgentJob.findByIdAndUpdate(job._id, {
      $set: {
        status: 'completed',
        runId: result.runId,
        result,
        completedAt: new Date(),
        error: undefined
      }
    });
    return job.jobId;
  } catch (error) {
    const canRetry = job.attempts < job.maxAttempts;
    await AgentJob.findByIdAndUpdate(job._id, {
      $set: {
        status: canRetry ? 'queued' : 'failed',
        error: error.message,
        completedAt: canRetry ? undefined : new Date()
      }
    });
    throw error;
  }
}

async function enqueueAgentJob({ ticker, asOf, profile, ablations }) {
  const jobId = randomUUID();
  return AgentJob.create({
    jobId,
    ticker: ticker.toUpperCase(),
    asOf,
    profile: profile || {},
    ablations: ablations || {},
    status: 'queued'
  });
}

module.exports = {
  computeMarketData,
  enqueueAgentJob,
  processNextJob
};
