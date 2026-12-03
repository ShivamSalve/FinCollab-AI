const Backtester = require('./backtester');
const { runMultiAgentConsensus } = require('./orchestrator');

const ABLATION_SCENARIOS = {
  full_system: {},
  no_supervisor: { no_supervisor: true },
  no_rag: { no_rag: true },
  no_personalization: { no_personalization: true },
  single_agent: { single_agent: true }
};

async function runAblationStudy(baseConfig) {
  const results = [];
  
  for (const [name, ablations] of Object.entries(ABLATION_SCENARIOS)) {
    console.log(`\n--- Running Ablation: ${name} ---`);
    const engine = new Backtester(baseConfig);
    
    // In a full implementation, we'd loop through engine steps and call:
    // runMultiAgentConsensus(ticker, date, marketData, ragDocs, profile, ablations)
    // For this skeleton, we just run the engine
    const runResult = await engine.run();
    runResult.scenarioName = name;
    results.push(runResult);
  }
  
  return results;
}

module.exports = {
  ABLATION_SCENARIOS,
  runAblationStudy
};
