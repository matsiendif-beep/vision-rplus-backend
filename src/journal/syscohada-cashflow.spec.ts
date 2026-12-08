import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSyscohadaCashFlow } from './syscohada-cashflow';
import type { AccountTotals } from './syscohada-statements';

const b = (code: string, debit: number, credit: number): AccountTotals => ({ code, label: code, debit, credit });
const v = (cf: ReturnType<typeof buildSyscohadaCashFlow>, ref: string) => cf.lines.find((l) => l.ref === ref)!.n;

// N-1 : capital 1 000 000 en banque. N : à-nouveaux + exercice.
const n1 = [b('101000', 0, 1_000_000), b('521100', 1_000_000, 0)];

test('TFT avec mouvements (à-nouveaux compris) : la trésorerie de fin égale celle du bilan', () => {
  const n = [
    b('101000', 0, 1_000_000), b('245100', 2_400_000, 0), b('284500', 0, 400_000),
    b('162000', 200_000, 1_500_000), b('401100', 0, 300_000),
    b('701100', 0, 5_000_000), b('601100', 2_800_000, 0), b('681300', 400_000, 0),
    b('521100', 7_500_000, 5_100_000),
  ];
  const cf = buildSyscohadaCashFlow(n, n1);
  assert.equal(v(cf, 'ZA'), 1_000_000);
  assert.equal(v(cf, 'FA'), 2_200_000);          // 1 800 000 + 400 000 de dotations
  assert.equal(v(cf, 'FE'), 300_000);
  assert.equal(v(cf, 'FG'), -2_400_000);
  assert.equal(v(cf, 'FO'), 1_500_000);
  assert.equal(v(cf, 'FQ'), -200_000);
  assert.equal(v(cf, 'ZG'), 1_400_000);
  assert.equal(v(cf, 'ZH'), 2_400_000);
  assert.equal(cf.ecart, 0);
});

test('TFT depuis une balance importée sans mouvements (soldes seuls) : même résultat global', () => {
  const n = [
    b('101000', 0, 1_000_000), b('245100', 2_400_000, 0), b('284500', 0, 400_000),
    b('162000', 0, 1_300_000), b('401100', 0, 300_000),
    b('701100', 0, 5_000_000), b('601100', 2_800_000, 0), b('681300', 400_000, 0),
    b('521100', 2_400_000, 0),
  ];
  const cf = buildSyscohadaCashFlow(n, n1);
  assert.equal(v(cf, 'FG'), -2_400_000);
  assert.equal(v(cf, 'ZE'), 1_300_000);           // variation nette des emprunts
  assert.equal(v(cf, 'ZH'), 2_400_000);
  assert.equal(cf.ecart, 0);
});

test('cession d\'immobilisation et dividendes', () => {
  // N-1 : véhicule 1 000 000 amorti 600 000, capital 1 000 000, résultat 400 000, banque 1 000 000
  const n1b = [b('245100', 1_000_000, 0), b('284500', 0, 600_000), b('101000', 0, 1_000_000),
               b('130000', 0, 400_000), b('521100', 1_000_000, 0)];
  // N : vente du véhicule 500 000 (VNC 400 000), dividendes 150 000, reste en réserves
  const n = [
    b('245100', 1_000_000, 1_000_000), b('284500', 600_000, 600_000), b('812000', 400_000, 0), b('822000', 0, 500_000),
    b('101000', 0, 1_000_000), b('130000', 400_000, 400_000), b('111000', 0, 250_000), b('465000', 150_000, 150_000),
    b('521100', 1_500_000, 150_000),
  ];
  const cf = buildSyscohadaCashFlow(n, n1b);
  assert.equal(v(cf, 'FA'), 0);                   // résultat 100 000 + VNC 400 000 − prix 500 000
  assert.equal(v(cf, 'FI'), 500_000);
  assert.equal(v(cf, 'FN'), -150_000);
  assert.equal(v(cf, 'ZH'), 1_350_000);
  assert.equal(cf.ecart, 0);
});
