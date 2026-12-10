import test from 'node:test';
import assert from 'node:assert/strict';
import { clamp, clampInt, positiveOr, roundToTenth, wholeNumberText } from '../../../src/shared/numbers.js';

test('positiveOr keeps a number above zero, else gives the fallback', () => {
  assert.deepEqual([3, '2.5', 0, -1, 'abc', undefined, Infinity].map((v) => positiveOr(v, null)), [3, 2.5, null, null, null, null, null]);
  assert.equal(positiveOr(0), 0);
  assert.equal(positiveOr('', Infinity), Infinity);
});

test('clamp holds a value in range; an inverted range gives its min', () => {
  assert.deepEqual([-5, 3, 12].map((v) => clamp(v, 0, 10)), [0, 3, 10]);
  assert.equal(clamp(0.5, 0, 1), 0.5);
  assert.equal(clamp(50, 100, 40), 100);
});

test('clampInt rounds, clamps, and falls back on what is not a number', () => {
  assert.deepEqual([2.4, 2.6, -3, 120, '7'].map((v) => clampInt(v, 0, 99)), [2, 3, 0, 99, 7]);
  assert.equal(clampInt('abc', 1, 20), 1);
  assert.equal(clampInt(undefined, 1, 20, 4), 4);
});

test('roundToTenth keeps one decimal', () => {
  assert.equal(roundToTenth(1.26), 1.3);
  assert.equal(roundToTenth(0.04), 0);
  assert.equal(roundToTenth(2), 2);
});

// One filter for every whole amount typed (coins, an XP change, a step of hit points).
test('a whole amount as typed keeps digits only, without leading zeros', () => {
  assert.equal(wholeNumberText('0012a3'), '123');
  assert.equal(wholeNumberText('-5'), '5');
  assert.equal(wholeNumberText('0'), '0');
  assert.equal(wholeNumberText(''), '');
  assert.equal(wholeNumberText(null), '');
});
