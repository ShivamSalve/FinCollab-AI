const assert = require('node:assert/strict');
const { test } = require('node:test');
const { combineSmaRsiSignals } = require('../engine/baselines');

test('combined SMA and RSI baseline trades only when both indicators agree', () => {
  assert.equal(combineSmaRsiSignals(110, 100, 25).recommendation, 'BUY');
  assert.equal(combineSmaRsiSignals(90, 100, 75).recommendation, 'SELL');
  assert.equal(combineSmaRsiSignals(110, 100, 50).recommendation, 'HOLD');
  assert.equal(combineSmaRsiSignals(90, 100, 25).recommendation, 'HOLD');
});

test('combined SMA and RSI baseline rejects non-finite inputs', () => {
  assert.throws(() => combineSmaRsiSignals(NaN, 100, 25), RangeError);
});
