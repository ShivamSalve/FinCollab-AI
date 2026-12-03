const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const Backtester = require('./engine/backtester');

async function executeTable72() {
  console.log('================================================================');
  console.log('EXECUTING ABLATION SUITE FOR TABLE 7.2: ABLATION RESULTS');
  console.log('Window: 2025-10-01 to 2026-01-01 | Capital: $100,000');
  console.log('Tickers: AAPL, MSFT, NVDA | Model: openai/gpt-oss-120b');
  console.log('================================================================\n');

  const baseConfig = {
    tickers: ['AAPL', 'MSFT', 'NVDA'],
    startDate: '2025-10-01',
    endDate: '2026-01-01',
    rebalanceFrequency: 'monthly',
    initialCapital: 100000,
    transactionCostBps: 10,
    slippageBps: 5,
    seed: 42
  };

  // 1. Full System
  console.log('\n--- 1/4: Running Full System ---');
  const fullEngine = new Backtester({
    ...baseConfig,
    ablations: {}
  });
  const fullResult = await fullEngine.run();

  // 2. Without RAG
  console.log('\n--- 2/4: Running Without RAG ---');
  const noRagEngine = new Backtester({
    ...baseConfig,
    ablations: { no_rag: true }
  });
  const noRagResult = await noRagEngine.run();

  // 3. Without Supervisor
  console.log('\n--- 3/4: Running Without Supervisor ---');
  const noSupEngine = new Backtester({
    ...baseConfig,
    ablations: { no_supervisor: true }
  });
  const noSupResult = await noSupEngine.run();

  // 4. Without Personalization
  console.log('\n--- 4/4: Running Without Personalization ---');
  const noPersEngine = new Backtester({
    ...baseConfig,
    personalization: {
      maxPositionWeight: 100,
      minCashBuffer: 0,
      riskTolerance: 'Aggressive'
    },
    ablations: { no_personalization: true }
  });
  const noPersResult = await noPersEngine.run();

  console.log('\n================================================================');
  console.log('SUMMARY TABLE 7.2 RESULTS (MEASURED ABLATION VALUES)');
  console.log('================================================================\n');

  const table = [
    {
      Configuration: 'Full system',
      'Cumulative return (%)': `${fullResult.metrics.cumulativeReturn.toFixed(2)}%`,
      'Sharpe ratio': fullResult.metrics.sharpeRatio.toFixed(2),
      'Max drawdown (%)': `${fullResult.metrics.maxDrawdown.toFixed(2)}%`,
      'Accuracy / F1': `${fullResult.metrics.decisionAccuracy.toFixed(1)}% / ${fullResult.metrics.macroF1.toFixed(2)}`
    },
    {
      Configuration: 'Without RAG',
      'Cumulative return (%)': `${noRagResult.metrics.cumulativeReturn.toFixed(2)}%`,
      'Sharpe ratio': noRagResult.metrics.sharpeRatio.toFixed(2),
      'Max drawdown (%)': `${noRagResult.metrics.maxDrawdown.toFixed(2)}%`,
      'Accuracy / F1': `${noRagResult.metrics.decisionAccuracy.toFixed(1)}% / ${noRagResult.metrics.macroF1.toFixed(2)}`
    },
    {
      Configuration: 'Without Supervisor',
      'Cumulative return (%)': `${noSupResult.metrics.cumulativeReturn.toFixed(2)}%`,
      'Sharpe ratio': noSupResult.metrics.sharpeRatio.toFixed(2),
      'Max drawdown (%)': `${noSupResult.metrics.maxDrawdown.toFixed(2)}%`,
      'Accuracy / F1': `${noSupResult.metrics.decisionAccuracy.toFixed(1)}% / ${noSupResult.metrics.macroF1.toFixed(2)}`
    },
    {
      Configuration: 'Without personalization',
      'Cumulative return (%)': `${noPersResult.metrics.cumulativeReturn.toFixed(2)}%`,
      'Sharpe ratio': noPersResult.metrics.sharpeRatio.toFixed(2),
      'Max drawdown (%)': `${noPersResult.metrics.maxDrawdown.toFixed(2)}%`,
      'Accuracy / F1': `${noPersResult.metrics.decisionAccuracy.toFixed(1)}% / ${noPersResult.metrics.macroF1.toFixed(2)}`
    }
  ];

  console.table(table);
  console.log('\nJSON Output:');
  console.log(JSON.stringify(table, null, 2));
}

executeTable72().catch(err => {
  console.error('Execution failure:', err);
  process.exit(1);
});
