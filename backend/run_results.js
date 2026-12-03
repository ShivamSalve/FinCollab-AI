const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
if (!process.env.GROQ_CACHE_ONLY) process.env.GROQ_CACHE_ONLY = '1';

const AgentRun = require('./models/AgentRun');
const Backtester = require('./engine/backtester');
const { runSmaRsiBaseline, runSpyBaseline } = require('./engine/baselines');
const { exportRun } = require('./engine/exporter');
const { MODEL_NAME } = require('./engine/orchestrator');

const REPLICATES = 5;
const SEED = 42;
const RISK_FREE_RATE = 0.04;
const START_DATE = '2025-10-01';
const END_DATE = '2026-01-01';
const UNIVERSE = ['AAPL', 'MSFT', 'NVDA'];
const SYSTEMS = [
  { key: 'full', name: 'FinCollab AI (full)' },
  { key: 'single', name: 'Single-agent LLM' },
  { key: 'rules', name: 'Rule-based (SMA crossover + RSI-14)' },
  { key: 'benchmark', name: 'Buy-and-hold S&P 500' }
];
const RUNS_DIR = path.join(__dirname, 'data', 'runs');

const runs = Object.fromEntries(SYSTEMS.map(system => [system.key, []]));
const runNameMarkers = {
  full: '_full_system_rep',
  single: '_single_agent_rep',
  rules: '_sma_rsi_combined_rep',
  benchmark: '_spy_buy_and_hold_rep'
};

function sampleStats(values) {
  const valid = values.filter(value => typeof value === 'number' && Number.isFinite(value));
  if (!valid.length) return null;
  const mean = valid.reduce((sum, value) => sum + value, 0) / valid.length;
  const variance = valid.length > 1
    ? valid.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (valid.length - 1)
    : 0;
  const sd = Math.sqrt(variance);
  return { mean, sd: sd < 1e-12 ? 0 : sd };
}

function calmarRatio(run) {
  const drawdownMagnitude = Math.abs(run.metrics.maxDrawdown);
  return drawdownMagnitude > 0
    ? run.metrics.annualizedReturn / drawdownMagnitude
    : null;
}

function getDailyReturns(run) {
  if (!Array.isArray(run.equityCurve) || run.equityCurve.length < 2) {
    throw new Error(`${run.scenarioName || 'Backtest'} did not produce a daily equity curve`);
  }
  const initialEquity = run.equityCurve[0].equity;
  if (!(initialEquity > 0)) throw new Error('Backtest starting equity must be positive');
  return run.equityCurve.map(point => ({
    date: point.date,
    cum_return: ((point.equity - initialEquity) / initialEquity) * 100
  }));
}

function meanCurve(systemRuns) {
  const curves = systemRuns.map(getDailyReturns);
  const dates = curves[0].map(point => point.date);
  for (const curve of curves.slice(1)) {
    if (curve.length !== dates.length || curve.some((point, index) => point.date !== dates[index])) {
      throw new Error('Replicate daily dates do not align; refusing to synthesize a mean curve');
    }
  }
  const mean = curves[0].map((point, index) => ({
    date: point.date,
    cum_return: index === 0
      ? 0
      : curves.reduce((sum, curve) => sum + curve[index].cum_return, 0) / curves.length
  }));
  const lastPoint = mean[mean.length - 1];
  if (lastPoint.date > END_DATE) throw new Error('Daily equity data extends beyond the requested window');
  if (lastPoint.date < END_DATE) {
    mean.push({ date: END_DATE, cum_return: lastPoint.cum_return });
  }
  return mean;
}

function systemSummary(system, systemRuns) {
  const metric = key => sampleStats(systemRuns.map(run => run.metrics[key]));
  const accuracy = system.key === 'benchmark'
    ? null
    : metric('decisionAccuracy');
  const f1 = system.key === 'benchmark'
    ? null
    : metric('macroF1');
  return {
    name: system.name,
    n_decisions: sampleStats(systemRuns.map(run => run.metrics.totalDecisions)),
    cum_return: metric('cumulativeReturn'),
    ann_return: metric('annualizedReturn'),
    sharpe: metric('sharpeRatio'),
    max_dd: metric('maxDrawdown'),
    calmar: sampleStats(systemRuns.map(calmarRatio)),
    accuracy,
    f1
  };
}

function asRunResult(system, result, replicate) {
  result.config.replicate = replicate;
  result.config.seed = SEED;
  result.config.riskFreeRate = RISK_FREE_RATE;
  result.scenarioName = system;
  exportRun(result);
  return result;
}

function loadRunFromDisk(directory) {
  const runDir = path.join(RUNS_DIR, directory);
  const config = JSON.parse(fs.readFileSync(path.join(runDir, 'config.json'), 'utf8'));
  const metrics = JSON.parse(fs.readFileSync(path.join(runDir, 'metrics.json'), 'utf8'));
  const equityLines = fs.readFileSync(path.join(runDir, 'equity_curve.csv'), 'utf8').trim().split(/\r?\n/);
  const equityCurve = equityLines.slice(1).map(line => {
    const [date, equity] = line.split(',');
    return { date, equity: Number(equity) };
  });
  const decisionText = fs.readFileSync(path.join(runDir, 'decisions.jsonl'), 'utf8').trim();
  const decisions = decisionText ? decisionText.split(/\r?\n/).map(line => JSON.parse(line)) : [];
  return { config, metrics, equityCurve, decisions, scenarioName: directory };
}

function loadLatestReplicates() {
  const directoryNames = fs.readdirSync(RUNS_DIR)
    .filter(name => fs.statSync(path.join(RUNS_DIR, name)).isDirectory());
  for (const system of SYSTEMS) {
    const latestByReplicate = new Map();
    for (const directory of directoryNames.filter(name => name.includes(runNameMarkers[system.key]))) {
      const configPath = path.join(RUNS_DIR, directory, 'config.json');
      if (!fs.existsSync(configPath)) continue;
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (!Number.isInteger(config.replicate) || config.replicate < 1 || config.replicate > REPLICATES) continue;
      const previous = latestByReplicate.get(config.replicate);
      if (!previous || directory.localeCompare(previous) > 0) latestByReplicate.set(config.replicate, directory);
    }
    if (latestByReplicate.size !== REPLICATES) {
      throw new Error(`Expected ${REPLICATES} saved ${system.name} replicates; found ${latestByReplicate.size}`);
    }
    runs[system.key] = [...latestByReplicate.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, directory]) => loadRunFromDisk(directory));
  }
}

function writeResultFiles() {
  const systems = SYSTEMS.map(system => systemSummary(system, runs[system.key]));
  const dailySeries = SYSTEMS.map(system => ({
    name: system.name,
    values: meanCurve(runs[system.key])
  }));
  const dailyDates = dailySeries[0].values.map(point => point.date);
  if (dailySeries.some(series =>
    series.values.length !== dailyDates.length ||
    series.values.some((point, index) => point.date !== dailyDates[index])
  )) {
    throw new Error('System daily dates do not align; refusing to publish a synthetic comparison curve');
  }

  const results = {
    window: { start: START_DATE, end: END_DATE },
    universe: UNIVERSE,
    runs: REPLICATES,
    n_decisions: systems.find(system => system.name === 'FinCollab AI (full)').n_decisions.mean,
    risk_free_rate: RISK_FREE_RATE,
    risk_free_rate_units: 'annualized decimal',
    backtest_model: MODEL_NAME,
    repeatability: { seed: SEED, sameSeedAcrossRepeats: true },
    systems,
    ablation: null
  };
  const dailyValues = {
    window: { start: START_DATE, end: END_DATE },
    universe: UNIVERSE,
    runs: REPLICATES,
    aggregation: 'Arithmetic mean of per-run daily cumulative returns; prior close carried forward to a non-trading window end',
    last_trading_date: runs.full[0].equityCurve[runs.full[0].equityCurve.length - 1].date,
    end_value_policy: 'carry_forward_last_observed_close_on_non_trading_end',
    series: dailySeries
  };

  if (dailyValues.series.some(series => series.values[0].date !== START_DATE || series.values[0].cum_return !== 0)) {
    throw new Error('Daily curves must start at 0% on the requested start date');
  }
  for (const system of systems) {
    const series = dailyValues.series.find(item => item.name === system.name);
    const curveEnd = series.values[series.values.length - 1].cum_return;
    if (Math.abs(curveEnd - system.cum_return.mean) > 1e-9) {
      throw new Error(`Mean daily curve does not end at the mean cumulative return for ${system.name}`);
    }
  }

  const publicDir = path.join(__dirname, '..', 'frontend', 'public');
  fs.mkdirSync(publicDir, { recursive: true });
  fs.writeFileSync(path.join(publicDir, 'results.json'), `${JSON.stringify(results, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(publicDir, 'daily_values.json'), `${JSON.stringify(dailyValues, null, 2)}\n`, 'utf8');

  console.table(systems.map(system => ({
    System: system.name,
    Decisions: system.n_decisions ? `${system.n_decisions.mean} ± ${system.n_decisions.sd}` : 'n/a',
    'Cumulative return (%)': system.cum_return ? `${system.cum_return.mean} ± ${system.cum_return.sd}` : 'n/a',
    'Annualized return (%)': system.ann_return ? `${system.ann_return.mean} ± ${system.ann_return.sd}` : 'n/a',
    Sharpe: system.sharpe ? `${system.sharpe.mean} ± ${system.sharpe.sd}` : 'n/a',
    'Max drawdown (%)': system.max_dd ? `${system.max_dd.mean} ± ${system.max_dd.sd}` : 'n/a',
    Calmar: system.calmar ? `${system.calmar.mean} ± ${system.calmar.sd}` : 'n/a',
    Accuracy: system.accuracy ? `${system.accuracy.mean} ± ${system.accuracy.sd}` : 'n/a',
    F1: system.f1 ? `${system.f1.mean} ± ${system.f1.sd}` : 'n/a'
  })));
  console.log(`Wrote ${path.join(publicDir, 'results.json')}`);
  console.log(`Wrote ${path.join(publicDir, 'daily_values.json')}`);
}

async function run() {
  if (process.argv.includes('--aggregate-existing')) {
    loadLatestReplicates();
    writeResultFiles();
    return;
  }

  AgentRun.findOneAndUpdate = async () => ({ acknowledged: true });
  console.log('Agent-run database writes are disabled; each run will be exported locally.');
  console.log(`Backtest model: ${MODEL_NAME}; Groq cache-only mode: ${process.env.GROQ_CACHE_ONLY === '1'}`);
  console.log(`Window ${START_DATE} through ${END_DATE}; repeats ${REPLICATES}; seed ${SEED}; Sharpe risk-free rate ${RISK_FREE_RATE * 100}% annualized.`);

  const baseConfig = {
    tickers: UNIVERSE,
    startDate: START_DATE,
    endDate: END_DATE,
    rebalanceFrequency: 'monthly',
    initialCapital: 100000,
    transactionCostBps: 10,
    slippageBps: 5,
    riskFreeRate: RISK_FREE_RATE,
    seed: SEED
  };

  for (let replicate = 1; replicate <= REPLICATES; replicate++) {
    console.log(`\n=== Replicate ${replicate}/${REPLICATES} ===`);

    const full = await new Backtester({
      ...baseConfig,
      replicate,
      ablations: {}
    }).run();
    runs.full.push(asRunResult('full_system', full, replicate));

    const single = await new Backtester({
      ...baseConfig,
      replicate,
      ablations: { single_agent: true }
    }).run();
    runs.single.push(asRunResult('single_agent', single, replicate));

    const rules = await runSmaRsiBaseline({ ...baseConfig, replicate });
    runs.rules.push(rules);

    const benchmark = await runSpyBaseline({
      ...baseConfig,
      tickers: ['SPY'],
      replicate
    });
    runs.benchmark.push(benchmark);
  }

  writeResultFiles();
}

run().catch(error => {
  console.error('Backtest result generation failed:', error);
  process.exitCode = 1;
});
