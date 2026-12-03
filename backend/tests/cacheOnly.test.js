const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');

process.env.GROQ_API_KEY = '';
process.env.GROQ_CACHE_ONLY = '1';

const agentWorker = require('../engine/agentWorker');
agentWorker.computeMarketData = async () => ({
  currentPrice: 100,
  dma50: 100,
  dma200: 100,
  rsi: 50,
  beta: 1,
  var95: 0.02
});

const { callAgent } = require('../engine/orchestrator');
const fincollabRouter = require('../routes/fincollab');
const AgentRun = require('../models/AgentRun');
AgentRun.findOneAndUpdate = async () => ({ acknowledged: true });

test('cache-only mode rejects an uncached completion without calling Groq', async () => {
  await assert.rejects(
    callAgent(
      'CacheOnlyGuardTest',
      'ZZZ',
      '2099-12-31',
      `unique uncached test prompt ${process.pid}`,
      'openai/gpt-oss-120b'
    ),
    {
      message: /^ABORT_RUN_CACHE_ONLY: No cached LLM response for CacheOnlyGuardTest \(ZZZ @ 2099-12-31\); live Groq calls are disabled\.$/
    }
  );
});

test('query route returns the cache-only error without contacting Groq', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/fincollab', fincollabRouter);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/fincollab/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'Analyze QZX', ticker: 'QZX' })
    });
    const payload = await response.json();

    assert.equal(response.status, 503);
    assert.equal(payload.msg, 'Live multi-agent analysis is unavailable.');
    assert.match(
      payload.error,
      /ABORT_RUN_CACHE_ONLY: No cached LLM response for Fundamental \(QZX @ \d{4}-\d{2}-\d{2}\); live Groq calls are disabled\./
    );
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
});
