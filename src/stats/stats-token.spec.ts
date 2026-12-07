import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStatsToken } from './stats-token';

const T = 'a'.repeat(32);

test('statistiques désactivées sans jeton configuré ou jeton trop court', () => {
  assert.equal(checkStatsToken(undefined, T), 'disabled');
  assert.equal(checkStatsToken('court', 'court'), 'disabled');
});

test('jeton absent ou faux refusé, bon jeton accepté', () => {
  assert.equal(checkStatsToken(T, undefined), false);
  assert.equal(checkStatsToken(T, ''), false);
  assert.equal(checkStatsToken(T, 'b'.repeat(32)), false);
  assert.equal(checkStatsToken(T, T + 'x'), false);
  assert.equal(checkStatsToken(T, T), true);
});
