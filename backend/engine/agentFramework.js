const { randomUUID } = require('crypto');

const VALID_DECISIONS = new Set(['BUY', 'HOLD', 'SELL']);

class AgentContractError extends Error {
  constructor(agentName, message) {
    super(`${agentName}: ${message}`);
    this.name = 'AgentContractError';
  }
}

function validateSpecialistOutput(agentName, text) {
  const verdictMatch = text.match(/\*{0,2}\s*VERDICT\s*\*{0,2}\s*:\s*\*{0,2}\s*(BUY|HOLD|SELL)\*{0,2}\b/i);
  const scoreMatch = text.match(/\*{0,2}\s*SCORE\s*\*{0,2}\s*:\s*\*{0,2}\s*(\d{1,3})\b/i);
  const analysisMatch = text.match(/\*{0,2}\s*ANALYSIS\s*\*{0,2}\s*:\s*\*{0,2}\s*(.+)/is);

  if (!verdictMatch) throw new AgentContractError(agentName, 'missing BUY/HOLD/SELL VERDICT');

  const verdict = verdictMatch[1].toUpperCase();
  if (!VALID_DECISIONS.has(verdict)) {
    throw new AgentContractError(agentName, `invalid verdict ${verdict}`);
  }

  return {
    agent: agentName,
    verdict,
    score: scoreMatch ? Math.max(0, Math.min(100, Number(scoreMatch[1]))) : null,
    analysis: analysisMatch ? analysisMatch[1].trim().slice(0, 4000) : text.trim(),
    rawText: text.trim()
  };
}

function validateSupervisorOutput(text) {
  const recommendationMatch = text.match(/\*{0,2}\s*RECOMMENDATION\s*\*{0,2}\s*:\s*\*{0,2}\s*(BUY|HOLD|SELL)\*{0,2}\b/i);
  const confidenceMatch = text.match(/\*{0,2}\s*CONFIDENCE\s*\*{0,2}\s*:\s*\*{0,2}\s*(\d{1,3})\b/i);
  const contradictionMatch = text.match(/\*{0,2}\s*CONTRADICTION\s*\*{0,2}\s*:\s*\*{0,2}\s*(.+?)(?=\n\*{0,2}\s*RATIONALE\s*\*{0,2}\s*:|$)/is);
  const rationaleMatch = text.match(/\*{0,2}\s*RATIONALE\s*\*{0,2}\s*:\s*\*{0,2}\s*(.+)/is);

  if (!recommendationMatch || !confidenceMatch) {
    throw new AgentContractError('Supervisor', 'missing RECOMMENDATION or CONFIDENCE');
  }

  const recommendation = recommendationMatch[1].toUpperCase();
  const confidence = Math.max(0, Math.min(100, Number(confidenceMatch[1])));

  return {
    agent: 'Supervisor',
    recommendation,
    confidence,
    contradiction: contradictionMatch ? contradictionMatch[1].trim() : 'None',
    rationale: rationaleMatch ? rationaleMatch[1].trim().slice(0, 4000) : text.trim(),
    rawText: text.trim()
  };
}

class AgentRegistry {
  constructor() {
    this.agents = new Map();
  }

  register(definition) {
    if (!definition.name || typeof definition.run !== 'function') {
      throw new Error('Agent definition requires name and run');
    }
    this.agents.set(definition.name, definition);
  }

  get(name) {
    return this.agents.get(name);
  }

  names() {
    return [...this.agents.keys()];
  }
}

class AgentRuntime {
  constructor({ registry, traceSink } = {}) {
    this.registry = registry;
    this.traceSink = traceSink;
  }

  async runAll(tasks) {
    const results = await Promise.all(
      tasks.map(task => this.run(task).then(
        result => ({ status: 'fulfilled', ...result }),
        error => ({ status: 'rejected', error: error.message })
      ))
    );

    const failures = results.filter(result => result.status === 'rejected');
    if (failures.length > 0) {
      throw new Error(`Agent execution failed: ${failures.map(item => item.error).join('; ')}`);
    }
    return results;
  }

  async run({ runId, agentName, input, context = {}, retries = 1 }) {
    const agent = this.registry.get(agentName);
    if (!agent) throw new Error(`Agent not registered: ${agentName}`);
    if (!Number.isInteger(retries) || retries < 1) {
      throw new Error('Agent retries must be a positive integer');
    }

    const startedAt = new Date();
    let lastError;

    for (let attempt = 1; attempt <= retries; attempt++) {
      let output;
      try {
        const raw = await agent.run(input, context);
        output = agent.validate ? agent.validate(raw) : raw;
        lastError = undefined;
      } catch (error) {
        lastError = error;
        if (attempt < retries) continue;
      }

      if (lastError) break;
      const step = {
        runId,
        agent: agentName,
        attempt,
        startedAt,
        completedAt: new Date(),
        input,
        output,
        status: 'completed'
      };
      if (this.traceSink) await this.traceSink(step);
      return { output, step };
    }

    const step = {
      runId,
      agent: agentName,
      attempt: retries,
      startedAt,
      completedAt: new Date(),
      input,
      status: 'failed',
      error: lastError ? lastError.message : 'Agent execution failed'
    };
    if (this.traceSink) await this.traceSink(step);
    throw lastError;
  }
}

module.exports = {
  AgentContractError,
  AgentRegistry,
  AgentRuntime,
  randomUUID,
  validateSpecialistOutput,
  validateSupervisorOutput
};
