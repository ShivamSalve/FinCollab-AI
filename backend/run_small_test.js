const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const Backtester = require('./engine/backtester');
const { exportRun } = require('./engine/exporter');

async function runSmallTest() {
  console.log('================================================================');
  console.log('RUNNING 1-TICKER, 1-MONTH TEST (full_system)');
  console.log('Ticker: AAPL | Window: 2025-10-01 to 2025-11-03');
  console.log('Rebalance: monthly | Capital: $100,000 | Seed: 42');
  console.log('================================================================\n');

  const config = {
    tickers: ['AAPL'],
    startDate: '2025-10-01',
    endDate: '2025-11-03',
    rebalanceFrequency: 'monthly',
    initialCapital: 100000,
    transactionCostBps: 10,
    slippageBps: 5,
    seed: 42,
    modelName: 'openai/gpt-oss-120b',
    personalization: {
      maxPositionWeight: 18,
      minCashBuffer: 15,
      riskTolerance: 'Moderate'
    },
    ablations: {}
  };

  const engine = new Backtester(config);
  const result = await engine.run();
  result.scenarioName = 'full_system';

  const runPath = exportRun(result);

  console.log('\n================================================================');
  console.log('RUN COMPLETE & EXPORTED');
  console.log(`Exported to: ${runPath}`);
  console.log('================================================================\n');
}

runSmallTest().catch(err => {
  console.error('Fatal backtest failure:', err);
  process.exit(1);
});
