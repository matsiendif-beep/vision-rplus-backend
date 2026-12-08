import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { buildSyscohadaBalanceSheet, buildSyscohadaIncomeStatement, AccountTotals } from '../journal/syscohada-statements';
import { buildDsfWorkbook } from './dsf-workbook';
import { buildSyscohadaCashFlow } from '../journal/syscohada-cashflow';

const bal = (code: string, debit: number, credit: number): AccountTotals => ({ code, label: code, debit, credit });

test('la DSF reprend le bilan et le compte de résultat avec références, notes et contrôles', async () => {
  const n = [
    bal('101000', 0, 2_000_000), bal('245100', 2_400_000, 0), bal('284500', 0, 400_000),
    bal('521100', 1_500_000, 0), bal('401100', 0, 300_000),
    bal('701100', 0, 5_000_000), bal('601100', 2_800_000, 0), bal('681300', 400_000, 0), bal('571100', 600_000, 0),
  ];
  const n1 = [bal('101000', 0, 1_000_000), bal('521100', 1_000_000, 0)];
  const buf = await buildDsfWorkbook({
    denomination: 'Test SA', pays: 'Gabon', devise: 'XAF',
    exerciceDebut: new Date('2026-01-01'), exerciceFin: new Date('2026-12-31'), exerciceN1Fin: new Date('2025-12-31'),
  }, buildSyscohadaBalanceSheet(n, n1), buildSyscohadaIncomeStatement(n, n1), buildSyscohadaCashFlow(n, n1));

  const wb = XLSX.read(buf, { type: 'buffer' });
  assert.deepEqual(wb.SheetNames, ['Fiche R1', 'Bilan actif', 'Bilan passif', 'Compte de résultat', 'Tableau des flux', 'Détail par poste', 'Contrôles']);
  const rows = (s: string) => XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1 }) as any[][];
  const ref = (s: string, r: string) => rows(s).find((x) => x[0] === r)!;

  assert.deepEqual(ref('Bilan actif', 'AN').slice(2, 6), ['', 2_400_000, 400_000, 2_000_000]);
  assert.equal(ref('Bilan actif', 'AI')[2], '3');
  assert.equal(ref('Bilan actif', 'BZ')[5], ref('Bilan passif', 'DZ')[3]);
  assert.equal(ref('Bilan passif', 'DZ')[4], 1_000_000);              // colonne N-1
  assert.equal(ref('Compte de résultat', 'XI')[3], 1_800_000);        // 5 000 000 − 2 800 000 − 400 000
  assert.equal(ref('Bilan passif', 'CJ')[3], 1_800_000);
  assert.equal(ref('Tableau des flux', 'ZH')[3], 2_100_000);          // banque + caisse N
  assert.equal(rows('Contrôles').length, 5);
  assert.ok(rows('Contrôles').slice(1).every((r) => r[3] === 'OK'));
});
