const DECISIONS = ['BUY', 'HOLD', 'SELL'];

function applyPositionCap(recommendedWeight, maxPositionWeight) {
  if (!Number.isFinite(recommendedWeight) || recommendedWeight < 0 || recommendedWeight > 100) {
    throw new RangeError('Recommended position weight must be between 0 and 100 percent');
  }
  if (!Number.isFinite(maxPositionWeight) || maxPositionWeight < 0 || maxPositionWeight > 100) {
    throw new RangeError('Maximum position weight must be between 0 and 100 percent');
  }

  return {
    requestedWeight: recommendedWeight,
    maxPositionWeight,
    recommendedWeight: Math.min(recommendedWeight, maxPositionWeight),
    applied: recommendedWeight > maxPositionWeight
  };
}

const PROFILE_WEIGHTS = {
  conservative: { fundamental: 0.4, technical: 0.15, risk: 0.3, scenario: 0.15 },
  moderate: { fundamental: 0.3, technical: 0.25, risk: 0.25, scenario: 0.2 },
  'moderate-aggressive': { fundamental: 0.25, technical: 0.3, risk: 0.2, scenario: 0.25 },
  aggressive: { fundamental: 0.2, technical: 0.35, risk: 0.15, scenario: 0.3 }
};

function computeConsensus(opinions, options = {}) {
  const profileWeights = options.profileWeights || PROFILE_WEIGHTS.moderate;
  const credibilityWeights = options.credibilityWeights || {};
  const scores = { BUY: 0, HOLD: 0, SELL: 0 };
  const conflictTable = [];
  const presentVerdicts = new Set();
  let total = 0;

  for (const [agent, opinion] of Object.entries(opinions)) {
    if (!opinion || !DECISIONS.includes(opinion.verdict)) continue;
    const policyWeight = profileWeights[agent] || 0;
    const credibility = credibilityWeights[agent] ?? 1;
    const confidence = opinion.score == null ? 0.5 : Math.min(100, Math.max(0, opinion.score)) / 100;
    const score = policyWeight * credibility * confidence;
    scores[opinion.verdict] += score;
    total += score;
    presentVerdicts.add(opinion.verdict);
    conflictTable.push({ agent, verdict: opinion.verdict, score });
  }

  const ranked = [...DECISIONS].sort((a, b) => scores[b] - scores[a]);
  const tieThreshold = options.tieThreshold ?? 0.05;
  let decision = total === 0 || scores[ranked[0]] - scores[ranked[1]] <= tieThreshold
    ? 'HOLD'
    : ranked[0];
  const contradictionPenalty = presentVerdicts.size > 1 ? (options.contradictionPenalty ?? 0.1) : 0;
  const scenarioPenalty = options.scenarioPenalty ?? 0;
  let rawConfidence = total > 0
    ? Math.max(0, scores[decision] / total - contradictionPenalty - scenarioPenalty)
    : 0;

  if (decision !== 'HOLD' && rawConfidence < (options.minConfidence ?? 0.55)) {
    decision = 'HOLD';
    rawConfidence = total > 0
      ? Math.max(0, scores.HOLD / total - contradictionPenalty - scenarioPenalty)
      : 0;
  }

  return {
    decision,
    rawConfidence,
    scores,
    conflictTable,
    contradictionPenalty,
    scenarioPenalty,
    missingAgents: Object.keys(profileWeights).filter(agent => !opinions[agent])
  };
}

function getProfileWeights(profile = {}) {
  const risk = String(profile.riskTolerance || 'moderate').toLowerCase();
  const weights = { ...(PROFILE_WEIGHTS[risk] || PROFILE_WEIGHTS.moderate) };
  const horizon = String(profile.investmentHorizon || '').toLowerCase();

  if (horizon.includes('1-3') || horizon.includes('short')) {
    weights.technical += 0.1;
    weights.fundamental = Math.max(0, weights.fundamental - 0.1);
  } else if (horizon.includes('2-5') || horizon.includes('long')) {
    weights.fundamental += 0.1;
    weights.technical = Math.max(0, weights.technical - 0.1);
  }

  const total = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
  return Object.fromEntries(
    Object.entries(weights).map(([agent, weight]) => [agent, weight / total])
  );
}

module.exports = { applyPositionCap, computeConsensus, getProfileWeights };
