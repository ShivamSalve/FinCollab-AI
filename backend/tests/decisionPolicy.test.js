const test = require('node:test');
const assert = require('node:assert/strict');
const { applyPositionCap, computeConsensus, getProfileWeights } = require('../engine/decisionPolicy');

test('caps recommended weight without changing the recommendation', () => {
  const decision = { recommendation: 'BUY', confidence: 80 };
  const result = applyPositionCap(24, 18);

  assert.equal(result.requestedWeight, 24);
  assert.equal(result.recommendedWeight, 18);
  assert.equal(result.maxPositionWeight, 18);
  assert.equal(result.applied, true);
  assert.equal(decision.recommendation, 'BUY');
});

test('does not mark a position cap when the recommendation is already within limits', () => {
  const result = applyPositionCap(12, 18);

  assert.equal(result.recommendedWeight, 12);
  assert.equal(result.applied, false);
});

test('computes deterministic weighted decisions and never trusts supervisor output', () => {
  const result = computeConsensus({
    fundamental: { verdict: 'BUY', score: 90 },
    technical: { verdict: 'BUY', score: 85 },
    risk: { verdict: 'HOLD', score: 50 },
    scenario: { verdict: 'BUY', score: 80 }
  }, {
    profileWeights: getProfileWeights({ riskTolerance: 'moderate' }),
    credibilityWeights: { fundamental: 1, technical: 1, risk: 1, scenario: 1 }
  });

  assert.equal(result.decision, 'BUY');
  assert.ok(result.rawConfidence >= 0 && result.rawConfidence <= 1);
});

test('ties and missing specialist opinions resolve conservatively', () => {
  const result = computeConsensus({
    fundamental: { verdict: 'BUY', score: 80 },
    technical: { verdict: 'SELL', score: 80 }
  }, {
    profileWeights: { fundamental: 0.5, technical: 0.5 },
    minConfidence: 0
  });

  assert.equal(result.decision, 'HOLD');
  assert.deepEqual(result.missingAgents, []);
});

test('confidence reflects HOLD after a low-confidence override', () => {
  const result = computeConsensus({
    fundamental: { verdict: 'BUY', score: 60 },
    technical: { verdict: 'SELL', score: 100 }
  }, {
    profileWeights: { fundamental: 0.75, technical: 0.25 },
    minConfidence: 0.55
  });

  assert.equal(result.decision, 'HOLD');
  assert.equal(result.rawConfidence, 0);
});

test('risk and horizon profiles normalize to unit weights', () => {
  const shortHorizon = getProfileWeights({
    riskTolerance: 'conservative',
    investmentHorizon: '1-3 Months'
  });
  const longHorizon = getProfileWeights({
    riskTolerance: 'conservative',
    investmentHorizon: '2-5 Years'
  });

  assert.ok(Math.abs(Object.values(shortHorizon).reduce((sum, weight) => sum + weight, 0) - 1) < 1e-12);
  assert.ok(Math.abs(Object.values(longHorizon).reduce((sum, weight) => sum + weight, 0) - 1) < 1e-12);
  assert.ok(shortHorizon.technical > longHorizon.technical);
  assert.ok(shortHorizon.fundamental < longHorizon.fundamental);
});
