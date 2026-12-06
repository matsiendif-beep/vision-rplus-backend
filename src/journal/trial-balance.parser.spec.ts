import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { parseAmount, parseTrialBalance } from './trial-balance.parser';

const xlsxBuffer = (rows: any[][]) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Balance');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

describe('lecture d’une balance', () => {
  it('lit les montants au format français et comptable', () => {
    assert.equal(parseAmount('1 234 567,89'), 1234567.89);
    assert.equal(parseAmount('1.234.567,89'), 1234567.89);
    assert.equal(parseAmount('1,234,567.89'), 1234567.89);
    assert.equal(parseAmount('(1 000)'), -1000);
    assert.equal(parseAmount('250-'), -250);
    assert.equal(parseAmount(42), 42);
    assert.equal(parseAmount(''), 0);
    assert.equal(parseAmount(null), 0);
  });

  it('lit une balance Sage Excel à en-tête sur deux lignes et retient les soldes', () => {
    const buf = xlsxBuffer([
      ['CENTRE MEDICAL'],
      ['Balance des comptes du 01/01/25 au 30/09/25'],
      [],
      ['N° compte', 'Intitulé du compte', 'Mouvements', null, 'Soldes', null],
      [null, null, 'Débit', 'Crédit', 'Débit', 'Crédit'],
      ['10120000', 'Capital', 0, 200000000, 0, 200000000],
      ['401', 'Fournisseurs', 60, 160, null, 100],     // regroupement = somme des sous-comptes
      ['40110000', 'Fournisseur A', 50, 150, null, 100],
      ['40120000', 'Fournisseur B', 10, 10, null, null],
      ['52110000', 'Banque', 200000100, 0, 200000100, null],
      [null, 'Total classe 5', 200000100, 0, 200000100, 0],
      ['Total général', null, 1, 1, 1, 1],
    ]);
    const p = parseTrialBalance(buf);
    assert.equal(p.detected_end_date, '2025-09-30');
    assert.deepEqual(p.amount_columns, ['soldes']);
    assert.deepEqual(p.lines.map((l) => [l.code, l.debit - l.credit]), [
      ['10120000', -200000000], ['40110000', -100], ['40120000', 0], ['52110000', 200000100],
    ]);
    assert.ok(p.warnings.some((w) => w.includes('401')));
  });

  it('lit un CSV français (point-virgule, Windows-1252, montants « 1 234,56 »)', () => {
    const text = 'Compte;Intitulé;Mouvement débit;Mouvement crédit\r\n'
      + '"601000";"Achats de marchandises";"1 234,56";""\r\n'
      + '571000;Caisse;;1 234,56\r\n';
    const buf = Buffer.from(text, 'latin1');                  // é encodé sur un octet
    const p = parseTrialBalance(buf);
    assert.deepEqual(p.lines, [
      { code: '601000', label: 'Achats de marchandises', debit: 1234.56, credit: 0 },
      { code: '571000', label: 'Caisse', debit: 0, credit: 1234.56 },
    ]);
  });

  it('lit le CSV d’écritures Vision R+ et additionne les doublons', () => {
    const text = 'date;piece;compte;tiers;libelle;debit;credit;journal_type\n'
      + '30/09/2026;BAL;401100;;Fournisseur;;100;od\n'
      + '30/09/2026;BAL;401100;;Fournisseur;30;;od\n'
      + '30/09/2026;BAL;521100;;Banque;70;;od\n';
    const p = parseTrialBalance(Buffer.from(text, 'utf8'));
    assert.deepEqual(p.lines.map((l) => [l.code, l.debit, l.credit]), [['401100', 30, 100], ['521100', 70, 0]]);
  });

  it('refuse un fichier sans en-tête de balance', () => {
    assert.throws(() => parseTrialBalance(Buffer.from('a;b;c\n1;2;3\n')), /En-têtes de la balance introuvables/);
  });
});
