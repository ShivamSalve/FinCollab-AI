const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AgentContractError,
  AgentRegistry,
  AgentRuntime,
  validateSpecialistOutput,
  validateSupervisorOutput
} = require('../engine/agentFramework');

test('validates specialist output into a typed result', () => {
  const output = validateSpecialistOutput(
    'Technical',
    'VERDICT: BUY\nSCORE: 82\nANALYSIS: Momentum is positive.'
  );

  assert.equal(output.agent, 'Technical');
  assert.equal(output.verdict, 'BUY');
  assert.equal(output.score, 82);
  assert.equal(output.analysis, 'Momentum is positive.');
});

test('validates specialist and supervisor output with Markdown emphasis', () => {
  const specialist = validateSpecialistOutput(
    'Fundamental',
    '**VERDICT:** HOLD\n**SCORE:** 71\n**ANALYSIS:** Valuation is neutral.'
  );
  const supervisor = validateSupervisorOutput(
    '**RECOMMENDATION:** BUY\n**CONFIDENCE:** 82\n**CONTRADICTION:** Risk is elevated.\n**RATIONALE:** Use a measured allocation.'
  );

  assert.equal(specialist.verdict, 'HOLD');
  assert.equal(specialist.score, 71);
  assert.equal(specialist.analysis, 'Valuation is neutral.');
  assert.equal(supervisor.recommendation, 'BUY');
  assert.equal(supervisor.confidence, 82);
  assert.equal(supervisor.contradiction, 'Risk is elevated.');
  assert.equal(supervisor.rationale, 'Use a measured allocation.');
});

test('rejects a specialist response without a valid verdict', () => {
  assert.throws(
    () => validateSpecialistOutput('Risk', 'ANALYSIS: No verdict provided'),
    AgentContractError
  );
});

test('validates structured supervisor output', () => {
  const output = validateSupervisorOutput(
    'RECOMMENDATION: HOLD\nCONFIDENCE: 73\nCONTRADICTION: Momentum conflicts with valuation\nRATIONALE: Use a cautious allocation.'
  );

  assert.equal(output.recommendation, 'HOLD');
  assert.equal(output.confidence, 73);
  assert.equal(output.contradiction, 'Momentum conflicts with valuation');
});

test('agent registry dispatches and records successful runtime output', async () => {
  const registry = new AgentRegistry();
  registry.register({
    name: 'TestAgent',
    run: async () => ({ status: 'ok' }),
    validate: output => output
  });

  const traces = [];
  const runtime = new AgentRuntime({
    registry,
    traceSink: async step => traces.push(step)
  });

  const result = await runtime.run({
    runId: 'test-run',
    agentName: 'TestAgent',
    input: { ticker: 'AAPL' }
  });

  assert.equal(result.output.status, 'ok');
  assert.equal(traces.length, 1);
  assert.equal(traces[0].status, 'completed');
});

test('runtime rejects after one agent fails in runAll', async () => {
  const registry = new AgentRegistry();
  registry.register({
    name: 'GoodAgent',
    run: async () => ({ status: 'ok' }),
    validate: output => output
  });
  registry.register({
    name: 'FailingAgent',
    run: async () => { throw new Error('test failure'); },
    validate: output => output
  });

  const runtime = new AgentRuntime({ registry });

  await assert.rejects(
    runtime.runAll([
      { runId: 'parallel-run', agentName: 'GoodAgent', input: {}, retries: 1 },
      { runId: 'parallel-run', agentName: 'FailingAgent', input: {}, retries: 1 }
    ]),
    /Agent execution failed/
  );
});

test('runtime retries agent errors but does not retry failed trace persistence', async () => {
  const registry = new AgentRegistry();
  let agentCalls = 0;
  registry.register({
    name: 'RetryAgent',
    run: async () => {
      agentCalls += 1;
      if (agentCalls === 1) throw new Error('transient provider error');
      return { result: 'ok' };
    }
  });

  const traces = [];
  const runtime = new AgentRuntime({
    registry,
    traceSink: async step => traces.push(step)
  });
  const output = await runtime.run({
    runId: 'retry-run',
    agentName: 'RetryAgent',
    input: {},
    retries: 2
  });
  assert.equal(agentCalls, 2);
  assert.equal(output.output.result, 'ok');
  assert.equal(traces[0].attempt, 2);

  let sinkCalls = 0;
  const failingTraceRuntime = new AgentRuntime({
    registry,
    traceSink: async () => {
      sinkCalls += 1;
      throw new Error('trace storage unavailable');
    }
  });
  await assert.rejects(
    failingTraceRuntime.run({
      runId: 'trace-failure',
      agentName: 'RetryAgent',
      input: {},
      retries: 3
    }),
    /trace storage unavailable/
  );
  assert.equal(sinkCalls, 1);
});
