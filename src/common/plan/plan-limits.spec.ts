import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectivePlan, founderAccessUntil, DEFAULT_FOUNDER_ACCESS_UNTIL } from './plan-limits.service';

const until = new Date('2027-04-01T00:00:00Z');

test('accès fondateur : la formule Gratuit a les limites Pro jusqu\'à la date de fin', () => {
  assert.equal(effectivePlan('free', new Date('2026-12-08T10:00:00Z'), until), 'pro');
  assert.equal(effectivePlan('free', new Date('2027-03-31T23:59:59Z'), until), 'pro');
  assert.equal(effectivePlan('free', new Date('2027-04-01T00:00:00Z'), until), 'free');
});

test('les formules payantes ne changent pas', () => {
  assert.equal(effectivePlan('pro', new Date('2026-12-08T10:00:00Z'), until), 'pro');
  assert.equal(effectivePlan('cabinet', new Date('2026-12-08T10:00:00Z'), until), 'cabinet');
});

test('date de fin configurable, valeur invalide ignorée', () => {
  assert.equal(founderAccessUntil('2027-06-30T00:00:00Z').toISOString(), '2027-06-30T00:00:00.000Z');
  assert.equal(founderAccessUntil('pas une date').toISOString(), new Date(DEFAULT_FOUNDER_ACCESS_UNTIL).toISOString());
  assert.equal(founderAccessUntil('').toISOString(), new Date(DEFAULT_FOUNDER_ACCESS_UNTIL).toISOString());
});
