const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const mongoose = require('mongoose');
const Backtester = require('./engine/backtester');
const { runSpyBaseline, runSmaBaseline, runRsiBaseline } = require('./engine/baselines');
const { exportRun } = require('./engine/exporter');

async function executeTable71() {
  console.log('================================================================');
  console.log('EXECUTING BACKTESTS FOR TABLE 7.1: MAIN RESULTS');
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

  // 1. Buy-and-hold S&P 500
  console.log('\n--- 1/4: Running Buy-and-hold S&P 500 (SPY) ---');
  const spyResult = await runSpyBaseline(baseConfig);

  // 2. Rule-based Indicators (SMA Crossover & RSI Momentum)
  console.log('\n--- 2/4: Running Rule-Based Indicators ---');
  const smaResult = await runSmaBaseline(baseConfig);
  const rsiResult = await runRsiBaseline(baseConfig);

  // 3. Single-Agent LLM
  console.log('\n--- 3/4: Running Single-Agent LLM ---');
  const singleAgentEngine = new Backtester({
    ...baseConfig,
    ablations: { single_agent: true }
  });
  const singleAgentResult = await singleAgentEngine.run();
  singleAgentResult.scenarioName = 'single_agent';
  exportRun(singleAgentResult);

  // 4. FinCollab AI (full)
  console.log('\n--- 4/4: Running FinCollab AI (full) ---');
  const fullEngine = new Backtester({
    ...baseConfig,
    ablations: {}
  });
  const fullResult = await fullEngine.run();
  fullResult.scenarioName = 'full_system';
  exportRun(fullResult);

  console.log('\n================================================================');
  console.log('SUMMARY TABLE 7.1 RESULTS (MEASURED VALUES)');
  console.log('================================================================\n');

  const table = [
    {
      System: 'FinCollab AI (full)',
      'Cumulative return (%)': `${fullResult.metrics.cumulativeReturn.toFixed(2)}%`,
      'Annualised return (%)': `${fullResult.metrics.annualizedReturn.toFixed(2)}%`,
      'Sharpe ratio': fullResult.metrics.sharpeRatio.toFixed(2),
      'Max drawdown (%)': `${fullResult.metrics.maxDrawdown.toFixed(2)}%`,
      'Accuracy / F1': `${fullResult.metrics.decisionAccuracy.toFixed(1)}% / ${fullResult.metrics.macroF1.toFixed(2)}`
    },
    {
      System: 'Single-agent LLM',
      'Cumulative return (%)': `${singleAgentResult.metrics.cumulativeReturn.toFixed(2)}%`,
      'Annualised return (%)': `${singleAgentResult.metrics.annualizedReturn.toFixed(2)}%`,
      'Sharpe ratio': singleAgentResult.metrics.sharpeRatio.toFixed(2),
      'Max drawdown (%)': `${singleAgentResult.metrics.maxDrawdown.toFixed(2)}%`,
      'Accuracy / F1': `${singleAgentResult.metrics.decisionAccuracy.toFixed(1)}% / ${singleAgentResult.metrics.macroF1.toFixed(2)}`
    },
    {
      System: 'Rule-based indicators (RSI)',
      'Cumulative return (%)': `${rsiResult.metrics.cumulativeReturn.toFixed(2)}%`,
      'Annualised return (%)': `${rsiResult.metrics.annualizedReturn.toFixed(2)}%`,
      'Sharpe ratio': rsiResult.metrics.sharpeRatio.toFixed(2),
      'Max drawdown (%)': `${rsiResult.metrics.maxDrawdown.toFixed(2)}%`,
      'Accuracy / F1': `${rsiResult.metrics.decisionAccuracy.toFixed(1)}% / ${rsiResult.metrics.macroF1.toFixed(2)}`
    },
    {
      System: 'Rule-based indicators (SMA)',
      'Cumulative return (%)': `${smaResult.metrics.cumulativeReturn.toFixed(2)}%`,
      'Annualised return (%)': `${smaResult.metrics.annualizedReturn.toFixed(2)}%`,
      'Sharpe ratio': smaResult.metrics.sharpeRatio.toFixed(2),
      'Max drawdown (%)': `${smaResult.metrics.maxDrawdown.toFixed(2)}%`,
      'Accuracy / F1': `${smaResult.metrics.decisionAccuracy.toFixed(1)}% / ${smaResult.metrics.macroF1.toFixed(2)}`
    },
    {
      System: 'Buy-and-hold S&P 500',
      'Cumulative return (%)': `${spyResult.metrics.cumulativeReturn.toFixed(2)}%`,
      'Annualised return (%)': `${spyResult.metrics.annualizedReturn.toFixed(2)}%`,
      'Sharpe ratio': spyResult.metrics.sharpeRatio.toFixed(2),
      'Max drawdown (%)': `${spyResult.metrics.maxDrawdown.toFixed(2)}%`,
      'Accuracy / F1': 'n/a'
    }
  ];

  console.table(table);
  console.log('\nJSON Output:');
  console.log(JSON.stringify(table, null, 2));

  const headers = Object.keys(table[0]);
  const csvEscape = value => `"${String(value).replace(/"/g, '""')}"`;
  const csv = [
    headers.map(csvEscape).join(','),
    ...table.map(row => headers.map(header => csvEscape(row[header])).join(','))
  ].join('\r\n');
  const exportDir = path.join(__dirname, 'data', 'export');
  fs.mkdirSync(exportDir, { recursive: true });
  const reportPath = path.join(exportDir, 'main_results_table.csv');
  fs.writeFileSync(reportPath, `${csv}\r\n`, 'utf8');
  console.log(`Saved report-ready table to ${reportPath}`);
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  try {
    await executeTable71();
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(err => {
  console.error('Execution failure:', err);
  process.exitCode = 1;
});
