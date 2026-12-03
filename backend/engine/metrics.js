function computeCumulativeReturn(equityCurve) {
  if (!equityCurve || equityCurve.length < 2) return 0;
  const start = equityCurve[0].equity;
  const end = equityCurve[equityCurve.length - 1].equity;
  if (start <= 0) return 0;
  return ((end - start) / start) * 100;
}

function computeAnnualizedReturn(equityCurve, totalDays) {
  if (!equityCurve || equityCurve.length < 2 || totalDays <= 0) return 0;
  const cr = computeCumulativeReturn(equityCurve) / 100;
  const years = totalDays / 365.25;
  if (years <= 0) return 0;
  return (Math.pow(Math.max(0, 1 + cr), 1 / years) - 1) * 100;
}

function computeDailyReturns(equityCurve) {
  if (!equityCurve || equityCurve.length < 2) return [];
  const returns = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prev = equityCurve[i - 1].equity;
    const curr = equityCurve[i].equity;
    if (prev > 0) {
      returns.push((curr - prev) / prev);
    }
  }
  return returns;
}

function computeVolatility(equityCurve) {
  const returns = computeDailyReturns(equityCurve);
  if (returns.length < 2) return 0;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / (returns.length - 1);
  const dailyStdDev = Math.sqrt(variance);
  return dailyStdDev * Math.sqrt(252) * 100;
}

function computeSharpeRatio(equityCurve, riskFreeRate = 0.04) {
  const returns = computeDailyReturns(equityCurve);
  if (returns.length < 2) return 0;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / (returns.length - 1);
  const dailyStdDev = Math.sqrt(variance);
  const annStdDev = dailyStdDev * Math.sqrt(252);
  const annReturn = mean * 252;
  if (annStdDev === 0) return 0;
  return (annReturn - riskFreeRate) / annStdDev;
}

function computeSortinoRatio(equityCurve, riskFreeRate = 0.04) {
  const returns = computeDailyReturns(equityCurve);
  if (returns.length < 2) return 0;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const downsideDiffs = returns.map(r => Math.min(0, r));
  const downsideVariance = downsideDiffs.reduce((a, b) => a + Math.pow(b, 2), 0) / returns.length;
  const downsideStdDev = Math.sqrt(downsideVariance) * Math.sqrt(252);
  const annReturn = mean * 252;
  if (downsideStdDev === 0) return annReturn > riskFreeRate ? 9.99 : 0;
  return (annReturn - riskFreeRate) / downsideStdDev;
}

function computeMaxDrawdown(equityCurve) {
  if (!equityCurve || equityCurve.length < 2) return 0;
  let maxEq = -Infinity;
  let maxDD = 0;
  for (const point of equityCurve) {
    if (point.equity > maxEq) maxEq = point.equity;
    if (maxEq > 0) {
      const dd = (point.equity - maxEq) / maxEq;
      if (dd < maxDD) maxDD = dd;
    }
  }
  return maxDD * 100;
}

function computeTurnover(trades, avgEquity) {
  if (!trades || trades.length === 0 || !avgEquity || avgEquity <= 0) return 0;
  const totalVolume = trades.reduce((sum, t) => sum + Math.abs(t.notional || (t.shares * t.execPrice)), 0);
  return (totalVolume / avgEquity) * 100;
}

function computeDecisionAccuracy(decisions) {
  if (!decisions || decisions.length === 0) return 0;
  let evaluated = 0;
  let correct = 0;
  for (const d of decisions) {
    if (d.forwardReturn !== undefined && d.forwardReturn !== null) {
      evaluated++;
      const isBuy = d.recommendation === 'BUY' && d.forwardReturn > 0;
      const isSell = d.recommendation === 'SELL' && d.forwardReturn < 0;
      const isHold = d.recommendation === 'HOLD' && Math.abs(d.forwardReturn) <= 0.03;
      if (isBuy || isSell || isHold) correct++;
    }
  }
  return evaluated > 0 ? (correct / evaluated) * 100 : 0;
}

function computeMacroF1(decisions) {
  if (!decisions || decisions.length === 0) return 0;
  const classes = ['BUY', 'HOLD', 'SELL'];
  let f1Sum = 0;
  let validClasses = 0;

  for (const cls of classes) {
    let tp = 0, fp = 0, fn = 0;
    for (const d of decisions) {
      if (d.forwardReturn === undefined || d.forwardReturn === null) continue;
      const trueCls = d.forwardReturn > 0.03 ? 'BUY' : d.forwardReturn < -0.03 ? 'SELL' : 'HOLD';
      const predCls = d.recommendation;
      if (predCls === cls && trueCls === cls) tp++;
      else if (predCls === cls && trueCls !== cls) fp++;
      else if (predCls !== cls && trueCls === cls) fn++;
    }
    const prec = tp + fp > 0 ? tp / (tp + fp) : 0;
    const rec = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
    if (tp + fp + fn > 0) {
      f1Sum += f1;
      validClasses++;
    }
  }

  return validClasses > 0 ? f1Sum / validClasses : 0;
}

function computeECE(decisions, numBins = 10) {
  if (!decisions || decisions.length === 0) return 0;
  let evaluated = decisions.filter(d => d.forwardReturn !== undefined && d.forwardReturn !== null);
  if (evaluated.length === 0) return 0;

  let totalN = evaluated.length;
  let ece = 0;

  for (let b = 0; b < numBins; b++) {
    const low = b / numBins;
    const high = (b + 1) / numBins;
    const inBin = evaluated.filter(d => {
      const conf = (d.confidence || 50) / 100;
      return conf >= low && (b === numBins - 1 ? conf <= high : conf < high);
    });

    if (inBin.length === 0) continue;
    const avgConf = inBin.reduce((s, d) => s + (d.confidence || 50) / 100, 0) / inBin.length;
    let correct = 0;
    for (const d of inBin) {
      const isBuy = d.recommendation === 'BUY' && d.forwardReturn > 0;
      const isSell = d.recommendation === 'SELL' && d.forwardReturn < 0;
      const isHold = d.recommendation === 'HOLD' && Math.abs(d.forwardReturn) <= 0.03;
      if (isBuy || isSell || isHold) correct++;
    }
    const acc = correct / inBin.length;
    ece += (inBin.length / totalN) * Math.abs(acc - avgConf);
  }

  return ece;
}

module.exports = {
  computeCumulativeReturn,
  computeAnnualizedReturn,
  computeDailyReturns,
  computeVolatility,
  computeSharpeRatio,
  computeSortinoRatio,
  computeMaxDrawdown,
  computeTurnover,
  computeDecisionAccuracy,
  computeMacroF1,
  computeECE
};
