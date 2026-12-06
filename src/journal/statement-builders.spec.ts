import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { balanceSheetFrom, incomeStatementFrom, PeriodAccountTotals } from './statement-builders';

const row = (code: string, net: number, account_type = 'actif'): PeriodAccountTotals => ({
  account_id: `id-${code}`, account_type, code, label: code,
  debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0,
});

describe('bilan simplifié : classement selon le sens du solde', () => {
  const rows = [
    row('101000', -1_000, 'passif'),
    row('244100', 900),
    row('284100', -100),            // amortissement : en déduction des immobilisations
    row('401100', -300, 'passif'),  // fournisseur créditeur → dettes fournisseurs
    row('401200', 40, 'passif'),    // fournisseur débiteur  → créances
    row('411000', 260),
    row('445200', 30, 'passif'),    // TVA récupérable débitrice → créances
    row('462000', -20, 'passif'),   // créditeur divers → autres dettes
    row('521100', 500, 'tresorerie'),
    row('521200', -60, 'tresorerie'),
    row('706000', -1_200, 'produit'),
    row('758000', 50, 'produit'),   // produit débiteur : vient en moins des produits
    row('604000', 900, 'charge'),
  ];

  it('classe 401 débiteur à l’actif et 52 créditeur en trésorerie-passif', () => {
    const b = balanceSheetFrom(rows, 'ohada');
    assert.deepEqual(b.actif.creances.map((r) => [r.account_code, r.solde]), [['401200', 40], ['411000', 260], ['445200', 30]]);
    assert.deepEqual(b.passif.dettes_fournisseurs.map((r) => [r.account_code, r.solde]), [['401100', 300]]);
    assert.deepEqual(b.passif.autres_dettes.map((r) => [r.account_code, r.solde]), [['462000', 20]]);
    assert.deepEqual(b.actif.tresorerie.map((r) => [r.account_code, r.solde]), [['521100', 500]]);
    assert.deepEqual(b.passif.tresorerie_passif.map((r) => [r.account_code, r.solde]), [['521200', 60]]);
    assert.deepEqual(b.actif.immobilisations.map((r) => [r.account_code, r.solde]), [['244100', 900], ['284100', -100]]);
  });

  it('s’équilibre avec le résultat de la période', () => {
    const b = balanceSheetFrom(rows, 'ohada');
    assert.equal(b.passif.resultat_exercice, 250);
    assert.equal(b.actif.total_actif, 1_630);
    assert.equal(b.passif.total_passif, 1_630);
    assert.equal(b.is_balanced, true);
  });

  it('compte de résultat : montants signés, classe 8 SYSCOHADA', () => {
    const cr = incomeStatementFrom([...rows, row('891000', 50, 'charge'), row('841000', -10, 'produit')], 'ohada');
    assert.equal(cr.total_produits, 1_200 - 50 + 10);
    assert.equal(cr.total_charges, 950);
    assert.equal(cr.resultat_net, 210);
    assert.equal(cr.nature_resultat, 'benefice');
  });
});
