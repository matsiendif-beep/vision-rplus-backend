// ════════════════════════════════════════════════════════════
//  Compte de résultat et bilan « simplifiés » (PCG et SYSCOHADA),
//  calculés à partir des totaux débit / crédit de chaque compte.
//  Fonctions pures, testées sans base de données.
//
//  Classement par numéro de compte (et non par type stocké), pour que
//  chaque compte des classes 1 à 5 soit repris au bilan et chaque
//  compte de charges / produits au résultat : le bilan s'équilibre
//  dès que les écritures sont équilibrées.
//  Comptes de tiers (classe 4) et de trésorerie (classe 5) : actif ou
//  passif selon le sens de leur solde, compte par compte
//  (401 débiteur → créances ; 52 créditeur → trésorerie-passif).
// ════════════════════════════════════════════════════════════
import { isOhadaClass8Charge, PlanSystem } from '../accounting-plans';
import type { AccountTotals } from './syscohada-statements';

export type AccountNature = 'debiteur' | 'crediteur';

export interface AccountBalance {
  account_id    : string;
  account_code  : string;
  account_label : string;
  account_type  : string;
  total_debit   : number;
  total_credit  : number;
  /** Montant porté dans la rubrique, signé dans le sens de la rubrique
   *  (négatif pour un amortissement à l'actif, une charge créditrice…). */
  solde         : number;
  nature        : AccountNature;
}

export interface PeriodAccountTotals extends AccountTotals {
  account_id   : string;
  account_type : string;
}

export interface IncomeStatement {
  produits        : AccountBalance[];
  charges         : AccountBalance[];
  total_produits  : number;
  total_charges   : number;
  resultat_net    : number;
  nature_resultat : 'benefice' | 'perte' | 'equilibre';
}

export interface BalanceSheet {
  actif: {
    immobilisations  : AccountBalance[];
    stocks           : AccountBalance[];
    creances         : AccountBalance[];
    tresorerie       : AccountBalance[];
    total_actif      : number;
  };
  passif: {
    capitaux_propres         : AccountBalance[];
    dettes_fournisseurs      : AccountBalance[];
    dettes_fiscales_sociales : AccountBalance[];
    emprunts                 : AccountBalance[];
    autres_dettes            : AccountBalance[];
    tresorerie_passif        : AccountBalance[];
    resultat_exercice        : number;
    total_passif             : number;
  };
  is_balanced    : boolean;
  ecart_bilan    : number;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export const isChargeCode = (system: PlanSystem, code: string) =>
  code[0] === '6' || (system === 'ohada' && code[0] === '8' && isOhadaClass8Charge(code));
export const isProduitCode = (system: PlanSystem, code: string) =>
  code[0] === '7' || (system === 'ohada' && code[0] === '8' && !isOhadaClass8Charge(code));

function toBalance(row: PeriodAccountTotals, solde: number): AccountBalance {
  const net = row.debit - row.credit;
  return {
    account_id:    row.account_id,
    account_code:  row.code,
    account_label: row.label,
    account_type:  row.account_type,
    total_debit:   round2(row.debit),
    total_credit:  round2(row.credit),
    solde:         round2(solde),
    nature:        net >= 0 ? 'debiteur' : 'crediteur',
  };
}

export function incomeStatementFrom(rows: PeriodAccountTotals[], system: PlanSystem): IncomeStatement {
  const produits: AccountBalance[] = [];
  const charges:  AccountBalance[] = [];
  for (const r of rows) {
    const net = r.debit - r.credit;
    if (Math.abs(net) < 0.005) continue;
    if (isProduitCode(system, r.code)) produits.push(toBalance(r, -net));
    else if (isChargeCode(system, r.code)) charges.push(toBalance(r, net));
  }
  const byCode = (a: AccountBalance, b: AccountBalance) => a.account_code.localeCompare(b.account_code);
  produits.sort(byCode); charges.sort(byCode);

  const total_produits = round2(produits.reduce((s, r) => s + r.solde, 0));
  const total_charges  = round2(charges.reduce((s, r) => s + r.solde, 0));
  const resultat_net   = round2(total_produits - total_charges);
  return {
    produits, charges, total_produits, total_charges, resultat_net,
    nature_resultat: resultat_net > 0 ? 'benefice' : resultat_net < 0 ? 'perte' : 'equilibre',
  };
}

export function balanceSheetFrom(rows: PeriodAccountTotals[], system: PlanSystem): BalanceSheet {
  const ohada = system === 'ohada';
  // Dettes financières : SYSCOHADA 16-19 (19 = provisions pour risques) ; PCG 15-17 (15 = provisions)
  const DETTES_FIN = ohada ? ['16', '17', '18', '19'] : ['15', '16', '17'];

  const s = {
    immobilisations: [] as AccountBalance[], stocks: [] as AccountBalance[],
    creances: [] as AccountBalance[], tresorerie: [] as AccountBalance[],
    capitaux_propres: [] as AccountBalance[], dettes_fournisseurs: [] as AccountBalance[],
    dettes_fiscales_sociales: [] as AccountBalance[], emprunts: [] as AccountBalance[],
    autres_dettes: [] as AccountBalance[], tresorerie_passif: [] as AccountBalance[],
  };

  for (const r of [...rows].sort((a, b) => a.code.localeCompare(b.code))) {
    const net = r.debit - r.credit;                     // > 0 : solde débiteur
    if (Math.abs(net) < 0.005) continue;
    const c = r.code;
    const actif  = (list: AccountBalance[]) => list.push(toBalance(r, net));
    const passif = (list: AccountBalance[]) => list.push(toBalance(r, -net));
    switch (c[0]) {
      case '1': passif(DETTES_FIN.some((p) => c.startsWith(p)) ? s.emprunts : s.capitaux_propres); break;
      case '2': actif(s.immobilisations); break;          // amortissements 28 / dépréciations 29 en négatif
      case '3': actif(s.stocks); break;
      case '4':
        if (c.startsWith('49') && !(ohada && c.startsWith('499'))) actif(s.creances); // dépréciations, en déduction
        else if (net > 0) actif(s.creances);
        else if (c.startsWith('40')) passif(s.dettes_fournisseurs);
        else if (/^4[234]/.test(c)) passif(s.dettes_fiscales_sociales);
        else passif(s.autres_dettes);
        break;
      case '5':
        // 58 virements internes et 59 dépréciations : restent à l'actif, en déduction
        if (net > 0 || /^5[89]/.test(c)) actif(s.tresorerie); else passif(s.tresorerie_passif);
        break;
    }
  }

  const sum = (l: AccountBalance[]) => l.reduce((t, r) => t + r.solde, 0);
  const { resultat_net } = incomeStatementFrom(rows, system);
  const total_actif  = round2(sum(s.immobilisations) + sum(s.stocks) + sum(s.creances) + sum(s.tresorerie));
  const total_passif = round2(
    sum(s.capitaux_propres) + sum(s.dettes_fournisseurs) + sum(s.dettes_fiscales_sociales)
    + sum(s.emprunts) + sum(s.autres_dettes) + sum(s.tresorerie_passif) + resultat_net,
  );
  const ecart = round2(Math.abs(total_actif - total_passif));

  return {
    actif: {
      immobilisations: s.immobilisations, stocks: s.stocks, creances: s.creances, tresorerie: s.tresorerie,
      total_actif,
    },
    passif: {
      capitaux_propres: s.capitaux_propres, dettes_fournisseurs: s.dettes_fournisseurs,
      dettes_fiscales_sociales: s.dettes_fiscales_sociales, emprunts: s.emprunts,
      autres_dettes: s.autres_dettes, tresorerie_passif: s.tresorerie_passif,
      resultat_exercice: resultat_net,
      total_passif,
    },
    is_balanced: ecart < 0.01,
    ecart_bilan: ecart,
  };
}
