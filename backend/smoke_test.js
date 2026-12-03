require('dotenv').config({ path: '../.env' });
const { runAblationStudy } = require('./engine/ablations');
const { exportRun } = require('./engine/exporter');

async function runSmokeTest() {
  const testConfig = {
    tickers: ['AAPL', 'MSFT', 'NVDA'],
    startDate: '2025-10-01',
    endDate: '2025-12-31',
    rebalanceFrequency: 'monthly',
    initialCapital: 100000
  };

  console.log('Running Ablation Smoke Test...');
  const results = await runAblationStudy(testConfig);
  
  for (const res of results) {
    exportRun(res);
  }
  
  console.log('Smoke test complete!');
}

runSmokeTest().catch(console.error);
