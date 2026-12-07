import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { buildWorkbook } from './company-export.service';

test('l\'export complet produit une feuille par type de données, en-têtes compris même vides', () => {
  const buf = buildWorkbook([
    { name: 'Ecritures', headers: ['date', 'compte', 'debit', 'credit'],
      rows: [{ date: '2026-01-31', compte: '521100', debit: 1500.5, credit: 0 }] },
    { name: 'Tiers', headers: ['nom', 'type'], rows: [] },
  ]);
  const wb = XLSX.read(buf, { type: 'buffer' });
  assert.deepEqual(wb.SheetNames, ['Ecritures', 'Tiers']);
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Ecritures']);
  assert.equal(rows[0].compte, '521100');
  assert.equal(rows[0].debit, 1500.5);
  const header = XLSX.utils.sheet_to_json(wb.Sheets['Tiers'], { header: 1 })[0];
  assert.deepEqual(header, ['nom', 'type']);
});
