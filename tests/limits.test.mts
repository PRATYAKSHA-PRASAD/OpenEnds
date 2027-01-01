import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollingLimit } from '../lib/limits.mts';
test('rolling limit reports seconds and expires each request separately', () => {
  const allow = rollingLimit(2, 60000);
  assert.deepEqual(
    [0, 500, 55000, 59999, 60000, 60001, 60500].map((t) => allow(t)),
    [0, 0, 5, 1, 0, 1, 0],
  );
});
