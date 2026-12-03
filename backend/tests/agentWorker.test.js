const test = require('node:test');
const assert = require('node:assert/strict');
const AgentJob = require('../models/AgentJob');

test('agent job model enforces queued job status states', async () => {
  const job = new AgentJob({
    jobId: 'job-test',
    ticker: 'nvda',
    asOf: '2026-12-01',
    status: 'queued'
  });

  await job.validate();
  assert.equal(job.ticker, 'NVDA');
  assert.equal(job.status, 'queued');
  assert.equal(job.attempts, 0);
});
