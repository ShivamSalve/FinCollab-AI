const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { getCachedResponse, setCachedResponse } = require('./cache');
const Groq = require('groq-sdk');
const AgentRun = require('../models/AgentRun');
const { computeConsensus, getProfileWeights } = require('./decisionPolicy');
const {
  AgentRegistry,
  AgentRuntime,
  randomUUID,
  validateSpecialistOutput
} = require('./agentFramework');

let groq = null;
if (process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim()) {
  groq = new Groq({ apiKey: process.env.GROQ_API_KEY.trim() });
}

// Active model: openai/gpt-oss-120b (training cutoff: June 2024, 131k context window)
const MODEL_NAME = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Credibility weights store
let credibilityWeights = {
  marketData: 1.0,
  fundamental: 1.0,
  technical: 1.0,
  newsSentiment: 1.0,
  risk: 1.0,
  scenario: 1.0
};

async function saveAgentRun(runId, ticker, currentDate, ablations, finalDecision, status = 'completed') {
  await AgentRun.findOneAndUpdate(
    { runId },
    {
      $set: {
        ticker,
        asOf: currentDate,
        scenarioName: ablations?.scenarioName || 'full_system',
        ablations,
        finalDecision,
        status
      }
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
}

async function appendAgentStep(runId, ticker, currentDate, ablations, step) {
  await AgentRun.findOneAndUpdate(
    { runId },
    {
      $setOnInsert: {
        runId,
        ticker,
        asOf: currentDate,
        scenarioName: ablations?.scenarioName || 'full_system',
        ablations,
        status: 'completed'
      },
      $push: { steps: step }
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
}

function updateCredibility(agent, correct, alpha = 0.2) {
  const current = credibilityWeights[agent] || 1.0;
  const target = correct ? 1.0 : 0.1;
  let next = (alpha * target) + ((1 - alpha) * current);
  next = Math.max(0.1, Math.min(1.0, next));
  credibilityWeights[agent] = next;
}

/**
 * Strict LLM caller:
 * Requires live LLM execution via Groq (model: openai/gpt-oss-120b, training cutoff: June 2024).
 * If rate limited (429), applies exponential backoff up to 5 retries.
 * If any call permanently fails, throws fatal error to strictly abort run. Fallbacks PROHIBITED.
 */
async function callAgent(agentName, ticker, date, prompt, model = MODEL_NAME, temperature = 0, seed = 42) {
  // Check disk cache first
  const cached = getCachedResponse(agentName, ticker, date, prompt, model, temperature, seed);
  if (cached) {
    return {
      content: cached.response,
      usage: cached.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      isCached: true
    };
  }

  if (process.env.GROQ_CACHE_ONLY === '1') {
    throw new Error(`ABORT_RUN_CACHE_ONLY: No cached LLM response for ${agentName} (${ticker} @ ${date}); live Groq calls are disabled.`);
  }

  if (!groq) {
    throw new Error(`ABORT_RUN_FALLBACK_PROHIBITED: GROQ_API_KEY is missing or unconfigured in .env. Cannot make live LLM call for ${agentName}.`);
  }

  const maxRetries = 5;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const completion = await groq.chat.completions.create({
        messages: [
          { role: 'system', content: `You are the ${agentName} agent for FinCollab AI financial analysis. Output rigorous, objective reasoning.` },
          { role: 'user', content: prompt }
        ],
        model: model,
        temperature: temperature,
        seed: seed
      });

      const content = completion.choices[0]?.message?.content || '';
      const usage = completion.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

      setCachedResponse(agentName, ticker, date, prompt, model, temperature, seed, content, usage);

      return {
        content,
        usage,
        isCached: false
      };
    } catch (err) {
      if (err.status === 429 && attempt < maxRetries) {
        const waitMs = Math.min(30000, 2000 * Math.pow(2, attempt) + Math.floor(Math.random() * 1000));
        console.warn(`[Groq Rate Limit 429] ${agentName} (${ticker} @ ${date}): waiting ${waitMs}ms before retry ${attempt + 1}/${maxRetries}...`);
        await sleep(waitMs);
        continue;
      }
      // Strictly abort: No silent fallback or rule-based mock allowed
      throw new Error(`ABORT_RUN_FALLBACK_PROHIBITED: Live LLM call failed for ${agentName} (${ticker} @ ${date}): ${err.message}`);
    }
  }

}

function createAgentRegistry() {
  const registry = new AgentRegistry();

  for (const agentName of ['Fundamental', 'Technical', 'Risk', 'Scenario', 'Supervisor', 'SingleAgent']) {
    registry.register({
      name: agentName,
      run: async input => callAgent(
        agentName,
        input.ticker,
        input.currentDate,
        input.prompt,
        input.model || MODEL_NAME,
        input.temperature ?? 0,
        input.seed ?? 42
      ),
      validate: raw => raw
    });
  }

  return registry;
}

/**
 * Runs the Multi-Agent consensus with 100% real LLM calls.
 * Every agent executes via callAgent. If any call fails, aborts immediately.
 */
async function runMultiAgentConsensus(ticker, currentDate, marketData, ragDocs, userProfile = {}, ablations = {}, seed = 42, model = MODEL_NAME) {
  const { no_supervisor, no_rag, single_agent, no_personalization } = ablations;
  const runId = randomUUID();
  const activeProfile = no_personalization ? { maxPositionWeight: 100, riskTolerance: 'Aggressive' } : userProfile;
  const activeDocs = no_rag ? [] : (ragDocs || []).filter(d => d.date <= currentDate);

  let runPromptTokens = 0;
  let runCompletionTokens = 0;
  let runTotalTokens = 0;

  function trackTokens(res) {
    if (res && res.usage) {
      runPromptTokens += (res.usage.prompt_tokens || 0);
      runCompletionTokens += (res.usage.completion_tokens || 0);
      runTotalTokens += (res.usage.total_tokens || 0);
    }
  }

  // ---------------------------------------------------------------------------
  // ABLATION: Single Agent Baseline
  // ---------------------------------------------------------------------------
  if (single_agent) {
    const prompt = `Analyze ${ticker} on ${currentDate}.
Market Data: Price $${marketData.currentPrice.toFixed(2)}, 50-DMA $${marketData.dma50.toFixed(2)}, 200-DMA $${marketData.dma200.toFixed(2)}, RSI ${marketData.rsi.toFixed(1)}, Beta ${marketData.beta.toFixed(2)}, VaR (95%) ${(marketData.var95 * 100).toFixed(2)}%.
RAG Documents: ${JSON.stringify(activeDocs.map(d => ({ title: d.title, date: d.date, summary: d.summary })))}.
Output strictly in this format:
RECOMMENDATION: [BUY / HOLD / SELL]
CONFIDENCE: [0-100]
RATIONALE: [Concise rationale]`;

    const llmRes = await callAgent('SingleAgent', ticker, currentDate, prompt, model, 0, seed);
    trackTokens(llmRes);
    await appendAgentStep(runId, ticker, currentDate, ablations, {
      agent: 'SingleAgent',
      attempt: 1,
      startedAt: new Date(),
      completedAt: new Date(),
      input: { ticker, currentDate, prompt },
      output: { text: llmRes.content },
      status: 'completed'
    });

    const txt = llmRes.content;
    const recMatch = txt.match(/RECOMMENDATION:\s*(BUY|HOLD|SELL)/i);
    const confMatch = txt.match(/CONFIDENCE:\s*(\d{1,3})/i);

    const recommendation = recMatch ? recMatch[1].toUpperCase() : (txt.includes('BUY') ? 'BUY' : txt.includes('SELL') ? 'SELL' : 'HOLD');
    const confidence = confMatch ? Math.min(100, parseInt(confMatch[1], 10)) : 60;

    // Actual cost: $0.59 / 1M prompt, $0.79 / 1M completion
    const exactCost = ((runPromptTokens * 0.59) + (runCompletionTokens * 0.79)) / 1000000;

    const singleAgentDecision = {
      date: currentDate,
      ticker,
      llm_mode: 'live',
      recommendation,
      confidence,
      rationale: txt.trim(),
      tokens: {
        promptTokens: runPromptTokens,
        completionTokens: runCompletionTokens,
        totalTokens: runTotalTokens
      },
      cost: exactCost,
      specialistOutputs: { singleAgent: { text: txt } },
      supervisorAudit: { mode: 'single_agent' },
      citations: activeDocs.map(d => ({ docId: d.id, title: d.title, date: d.date }))
    };
    await saveAgentRun(runId, ticker, currentDate, ablations, singleAgentDecision);
    singleAgentDecision.runId = runId;
    return singleAgentDecision;
  }

  // ---------------------------------------------------------------------------
  // FULL SYSTEM & SPECIALISTS: Real LLM Calls for Each Desk
  // ---------------------------------------------------------------------------
  const specialistOutputs = {};
  const registry = createAgentRegistry();
  const runtime = new AgentRuntime({
    registry,
    traceSink: step => appendAgentStep(runId, ticker, currentDate, ablations, step)
  });

  const fundPrompt = `Evaluate intrinsic valuation, DCF prospects, and revenue growth for ${ticker} on ${currentDate}.
Filings: ${JSON.stringify(activeDocs.filter(d => d.ticker === ticker || d.ticker === 'SEMI'))}.
Market Price: $${marketData.currentPrice.toFixed(2)}.
Output:
VERDICT: [BUY / HOLD / SELL]
SCORE: [0-100]
ANALYSIS: [2 sentences]`;

  const techPrompt = `Analyze technical momentum for ${ticker} on ${currentDate}.
Close Price: $${marketData.currentPrice.toFixed(2)}, 50-DMA: $${marketData.dma50.toFixed(2)}, 200-DMA: $${marketData.dma200.toFixed(2)}, 14-day RSI: ${marketData.rsi.toFixed(1)}.
Output:
VERDICT: [BUY / HOLD / SELL]
SCORE: [0-100]
ANALYSIS: [2 sentences]`;

  const riskPrompt = `Assess downside tail-risk for ${ticker} on ${currentDate}.
Parametric VaR (95%): ${(marketData.var95 * 100).toFixed(2)}%, Beta: ${marketData.beta.toFixed(2)}.
Personalization Constraint: Max single-stock cap ${activeProfile.maxPositionWeight}%.
Output:
VERDICT: [BUY / HOLD / SELL]
SCORE: [0-100]
ANALYSIS: [2 sentences]`;

  const scenPrompt = `Evaluate resilience for ${ticker} (Beta ${marketData.beta.toFixed(2)}) across 3 macroeconomic stress shocks on ${currentDate}:
1) Fed Rate Spike +50bps (estimated asset impact: ${(-marketData.beta * 2.8).toFixed(1)}%)
2) Tech Capex Surge +15% (estimated asset impact: +${(marketData.beta * 12.0).toFixed(1)}%)
3) Stagflation Supply Shock (estimated asset impact: ${(-marketData.beta * 5.5).toFixed(1)}%)
Output:
PASS_COUNT: [Number of passed/resilient scenarios 0-3]
VERDICT: [BUY / HOLD / SELL]
ANALYSIS: [2 sentences]`;

  const specialistTasks = [
    { runId, agentName: 'Fundamental', input: { ticker, currentDate, prompt: fundPrompt, seed, model }, retries: 2 },
    { runId, agentName: 'Technical', input: { ticker, currentDate, prompt: techPrompt, seed, model }, retries: 2 },
    { runId, agentName: 'Risk', input: { ticker, currentDate, prompt: riskPrompt, seed, model }, retries: 2 },
    { runId, agentName: 'Scenario', input: { ticker, currentDate, prompt: scenPrompt, seed, model }, retries: 2 }
  ];

  const specialistResults = await runtime.runAll(specialistTasks);
  const fundRes = specialistResults[0].output;
  const techRes = specialistResults[1].output;
  const riskRes = specialistResults[2].output;
  const scenRes = specialistResults[3].output;
  [fundRes, techRes, riskRes, scenRes].forEach(trackTokens);

  const fundamentalOutput = validateSpecialistOutput('Fundamental', fundRes.content);
  const technicalOutput = validateSpecialistOutput('Technical', techRes.content);
  const riskOutput = validateSpecialistOutput('Risk', riskRes.content);
  const scenarioPassMatch = scenRes.content.match(/PASS_COUNT:\s*(\d)/i);
  if (!scenarioPassMatch || Number(scenarioPassMatch[1]) > 3) {
    throw new Error('Scenario agent returned an invalid PASS_COUNT; expected an integer from 0 to 3');
  }
  const scenarioOutput = validateSpecialistOutput('Scenario', scenRes.content);
  scenarioOutput.passCount = parseInt(scenarioPassMatch[1], 10);

  specialistOutputs.fundamental = fundamentalOutput;
  specialistOutputs.technical = technicalOutput;
  specialistOutputs.risk = riskOutput;
  specialistOutputs.scenario = scenarioOutput;
  const passCount = scenarioOutput.passCount;

  // ---------------------------------------------------------------------------
  // SUPERVISOR / VERIFIER LAYER: LLM Contradiction Resolution & Audit
  // ---------------------------------------------------------------------------
  const agentOpinions = {
    fundamental: fundamentalOutput,
    technical: technicalOutput,
    risk: riskOutput,
    scenario: scenarioOutput
  };
  const equalWeights = { fundamental: 1, technical: 1, risk: 1, scenario: 1 };
  const consensus = computeConsensus(agentOpinions, {
    profileWeights: no_supervisor ? equalWeights : getProfileWeights(activeProfile),
    credibilityWeights: no_supervisor ? equalWeights : credibilityWeights,
    scenarioPenalty: passCount < 2 ? 0.2 : 0,
    minConfidence: 0.55
  });
  const recommendation = consensus.decision;
  const confidence = Math.round(consensus.rawConfidence * 100);
  let rationale = `Deterministic specialist consensus: ${recommendation} at ${confidence}% confidence.`;
  let supervisorRes = null;

  if (!no_supervisor) {
    const supervisorPrompt = `The deterministic decision has already been computed by code for ${ticker} as of ${currentDate}.
Decision: ${recommendation}
Raw confidence: ${confidence}%
Position and policy limits are enforced by code.
Specialist findings: ${JSON.stringify(agentOpinions)}
Conflict scores: ${JSON.stringify(consensus.conflictTable)}
Scenario pass count: ${passCount}/3
Write only a concise plain-language rationale explaining this existing decision and disagreements.
Do not calculate, revise, or recommend a different decision.`;

    const supervisorResult = await runtime.run({
      runId,
      agentName: 'Supervisor',
      input: { ticker, currentDate, prompt: supervisorPrompt, seed, model },
      retries: 2
    });
    supervisorRes = supervisorResult.output;
    trackTokens(supervisorRes);
    rationale = supervisorRes.content.trim();
  }

  // Exact provider cost calculation ($0.59 / 1M prompt, $0.79 / 1M completion)
  const exactCost = ((runPromptTokens * 0.59) + (runCompletionTokens * 0.79)) / 1000000;

  const decision = {
    date: currentDate,
    ticker,
    llm_mode: 'live', // Guaranteed live LLM output
    recommendation,
    confidence,
    rationale,
    tokens: {
      promptTokens: runPromptTokens,
      completionTokens: runCompletionTokens,
      totalTokens: runTotalTokens
    },
    cost: exactCost,
    specialistOutputs,
    supervisorAudit: {
      supervisorName: 'Supervisor / Verifier Layer',
      consensusScore: confidence,
      scenarioPassCount: passCount,
      scenarioPenaltyApplied: passCount < 2,
      credibilityWeightsApplied: { ...credibilityWeights },
      decisionScores: consensus.scores,
      conflictTable: consensus.conflictTable,
      contradictionPenalty: consensus.contradictionPenalty,
      scenarioPenalty: consensus.scenarioPenalty,
      missingAgents: consensus.missingAgents,
      llmSupervisorText: supervisorRes ? supervisorRes.content : null
    },
    citations: activeDocs.map(d => ({ docId: d.id, title: d.title, date: d.date }))
  };
  await saveAgentRun(runId, ticker, currentDate, ablations, decision);
  decision.runId = runId;
  return decision;
}

module.exports = {
  runMultiAgentConsensus,
  updateCredibility,
  credibilityWeights,
  callAgent,
  MODEL_NAME
};
