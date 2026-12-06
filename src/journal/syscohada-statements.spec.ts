import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AccountTotals, balanceSheetPlacement, buildSyscohadaBalanceSheet,
  buildSyscohadaIncomeStatement, incomeStatementRef, netResult,
} from './syscohada-statements';

/** Compte avec un solde net (débit si positif, crédit si négatif). */
const acc = (code: string, net: number, label = code): AccountTotals =>
  ({ code, label, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 });

const line = <T extends { ref: string }>(lines: T[], ref: string) => {
  const l = lines.find((x) => x.ref === ref);
  assert.ok(l, `poste ${ref} absent`);
  return l!;
};

describe('classement SYSCOHADA selon le sens du solde', () => {
  it('classe les fournisseurs débiteurs à l’actif et les clients créditeurs au passif', () => {
    assert.deepEqual(balanceSheetPlacement('401100', 500), { side: 'actif', ref: 'BH', contra: false });
    assert.deepEqual(balanceSheetPlacement('401100', -500), { side: 'passif', ref: 'DJ', contra: false });
    assert.deepEqual(balanceSheetPlacement('411000', -80), { side: 'passif', ref: 'DI', contra: false });
    assert.deepEqual(balanceSheetPlacement('411000', 80), { side: 'actif', ref: 'BI', contra: false });
  });

  it('classe une banque créditrice en trésorerie-passif et garde les virements internes à l’actif', () => {
    assert.deepEqual(balanceSheetPlacement('521100', -73_091), { side: 'passif', ref: 'DR', contra: false });
    assert.deepEqual(balanceSheetPlacement('571100', 10), { side: 'actif', ref: 'BS', contra: false });
    assert.deepEqual(balanceSheetPlacement('585000', -83_525_752), { side: 'actif', ref: 'BS', contra: false });
    assert.deepEqual(balanceSheetPlacement('599000', -1_034_639), { side: 'actif', ref: 'BS', contra: true });
  });

  it('met les dettes fiscales et sociales, autres dettes et dettes HAO selon le sens', () => {
    assert.equal(balanceSheetPlacement('431100', -1)!.ref, 'DK');
    assert.equal(balanceSheetPlacement('4211000000', 5_024_500)!.ref, 'BJ');
    assert.equal(balanceSheetPlacement('462100', -1)!.ref, 'DM');
    assert.equal(balanceSheetPlacement('471000', 1)!.ref, 'BJ');
    assert.equal(balanceSheetPlacement('481200', -1)!.ref, 'DH');
    assert.equal(balanceSheetPlacement('478100', 1)!.ref, 'BU');
    assert.equal(balanceSheetPlacement('479100', -1)!.ref, 'DV');
  });

  it('présente amortissements et dépréciations en déduction du poste d’actif', () => {
    assert.deepEqual(balanceSheetPlacement('284100', -100), { side: 'actif', ref: 'AM', contra: true });
    assert.deepEqual(balanceSheetPlacement('281300', -100), { side: 'actif', ref: 'AF', contra: true });
    assert.deepEqual(balanceSheetPlacement('491000', -100), { side: 'actif', ref: 'BI', contra: true });
    assert.deepEqual(balanceSheetPlacement('245100', 100), { side: 'actif', ref: 'AN', contra: false });
  });

  it('place les capitaux propres et les dettes financières', () => {
    assert.equal(balanceSheetPlacement('101200', -1)!.ref, 'CA');
    assert.equal(balanceSheetPlacement('111000', -1)!.ref, 'CF');
    assert.equal(balanceSheetPlacement('121000', -1)!.ref, 'CH');
    assert.equal(balanceSheetPlacement('129000', 1)!.ref, 'CH');
    assert.equal(balanceSheetPlacement('130100', -1)!.ref, 'CJ0');
    assert.equal(balanceSheetPlacement('162000', -1)!.ref, 'DA');
    assert.equal(balanceSheetPlacement('198000', -1)!.ref, 'DC');
    assert.equal(balanceSheetPlacement('601000', 1), null);
  });

  it('reprend chaque compte de gestion dans un poste du compte de résultat', () => {
    const expected: Record<string, string> = {
      '601000': 'RA', '602900': 'RC', '604100': 'RE', '603300': 'RF', '603100': 'RB', '611000': 'RG',
      '622200': 'RH', '632410': 'RH', '641300': 'RI', '658800': 'RJ', '661100': 'RK', '671200': 'RM',
      '681100': 'RL', '697000': 'RN', '701000': 'TA', '706100': 'TC', '707000': 'TD', '758800': 'TH',
      '781000': 'TI', '791000': 'TJ', '771000': 'TK', '821000': 'TN', '811000': 'RO', '841000': 'TO',
      '831000': 'RP', '871000': 'RQ', '891000': 'RS',
    };
    for (const [code, ref] of Object.entries(expected)) assert.equal(incomeStatementRef(code), ref, code);
    assert.equal(incomeStatementRef('411000'), null);
  });
});

describe('bilan SYSCOHADA', () => {
  // Petite balance équilibrée : bénéfice 300, un fournisseur débiteur, une banque créditrice
  const n: AccountTotals[] = [
    acc('101000', -1_000),
    acc('162000', -500),
    acc('244100', 1_200),
    acc('284100', -200),
    acc('401100', -400),            // fournisseur créditeur → DJ
    acc('401200', 50),              // fournisseur débiteur  → BH
    acc('411000', 900),
    acc('521100', 300),
    acc('521200', -50),             // banque créditrice → DR
    acc('706100', -2_000),
    acc('604100', 1_200),
    acc('661100', 500),
    // résultat : 2 000 − 1 700 = 300
  ];
  const n1: AccountTotals[] = [
    acc('101000', -1_000),
    acc('244100', 1_000),
    acc('521100', 100),
    acc('706100', -500),
    acc('604100', 400),
  ];

  it('s’équilibre et intègre le résultat de la période', () => {
    const b = buildSyscohadaBalanceSheet(n, n1);
    assert.equal(b.is_balanced, true);
    assert.equal(b.total_actif.n, 2_250);
    assert.equal(b.total_passif.n, 2_250);
    assert.equal(line(b.passif, 'CJ').n, 300);
    assert.equal(line(b.passif, 'CJ').n1, 100);
    assert.equal(b.total_actif.n1, 1_100);
    assert.deepEqual(b.ecart, { n: 0, n1: 0 });
  });

  it('présente brut, amortissements et net', () => {
    const b = buildSyscohadaBalanceSheet(n);
    assert.deepEqual(line(b.actif, 'AM').n, { brut: 1_200, amort: 200, net: 1_000 });
    assert.deepEqual(line(b.actif, 'AZ').n, { brut: 1_200, amort: 200, net: 1_000 });
    assert.equal(line(b.actif, 'AM').n1, null);
  });

  it('sépare fournisseurs débiteurs et créditeurs, banques débitrices et créditrices', () => {
    const b = buildSyscohadaBalanceSheet(n, n1);
    assert.equal(line(b.actif, 'BH').n.net, 50);
    assert.equal(line(b.passif, 'DJ').n, 400);
    assert.equal(line(b.actif, 'BS').n.net, 300);
    assert.equal(line(b.passif, 'DR').n, 50);
    assert.equal(line(b.passif, 'DT').n, 50);
    assert.deepEqual(line(b.actif, 'BS').comptes.map((c) => [c.code, c.n, c.n1]), [['521100', 300, 100]]);
  });

  it('signale les comptes qu’aucun poste ne reprend', () => {
    const b = buildSyscohadaBalanceSheet([...n, acc('905000', 10), acc('906000', -10)]);
    assert.deepEqual(b.non_classes.map((c) => c.code), ['905000', '906000']);
  });
});

describe('compte de résultat SYSCOHADA', () => {
  const n: AccountTotals[] = [
    acc('701000', -1_000), acc('601000', 600), acc('603100', -50),
    acc('706100', -5_000), acc('758800', 100),             // autres produits débiteurs : négatif
    acc('604100', 1_000), acc('611000', 100), acc('622200', 300), acc('632400', 200),
    acc('641000', 50), acc('658000', 25), acc('661100', 1_500),
    acc('791000', -40), acc('681100', 400),
    acc('771000', -10), acc('671200', 90),
    acc('821000', -300), acc('811000', 200),
    acc('891000', 100),
  ];

  it('calcule les soldes intermédiaires de gestion', () => {
    const cr = buildSyscohadaIncomeStatement(n);
    const v = (ref: string) => line(cr.lines, ref).n;
    assert.equal(v('XA'), 1_000 - 600 + 50);
    assert.equal(v('XB'), 6_000);
    assert.equal(v('TH'), -100);
    assert.equal(v('RH'), -500);
    assert.equal(v('XC'), 6_000 - 600 + 50 - 100 - 1_000 - 100 - 500 - 50 - 25);
    assert.equal(v('XD'), v('XC') - 1_500);
    assert.equal(v('XE'), v('XD') + 40 - 400);
    assert.equal(v('XF'), 10 - 90);
    assert.equal(v('XG'), v('XE') + v('XF'));
    assert.equal(v('XH'), 100);
    assert.equal(v('XI'), v('XG') + v('XH') - 100);
  });

  it('donne le même résultat que la balance des classes 6 à 8', () => {
    const cr = buildSyscohadaIncomeStatement(n, n.slice(0, 3));
    assert.equal(cr.resultat_net.n, netResult(n));
    assert.equal(cr.resultat_net.n1, netResult(n.slice(0, 3)));
    assert.equal(cr.chiffre_affaires.n1, 1_000);
  });
});
