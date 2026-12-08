// ── journal/syscohada-cashflow.ts ───────────────────────────
//  Tableau des flux de trésorerie (TFT) SYSCOHADA révisé, méthode
//  indirecte, calculé à partir des totaux des comptes N (cumul de
//  l'exercice, à-nouveaux compris) et des soldes N-1.
//
//  Les acquisitions / cessions d'immobilisations et les emprunts /
//  remboursements viennent des mouvements des comptes quand ils sont
//  cohérents avec la variation du solde ; sinon (balance importée sans
//  mouvements), de la variation du solde. Le contrôle final compare la
//  trésorerie de fin calculée (ZH) à celle du bilan : un écart signale
//  une opération non traçable (réévaluation, écart de conversion…).
// ─────────────────────────────────────────────────────────────
import {
  AccountTotals, SyscohadaBalanceSheet, SyscohadaIncomeStatement,
  buildSyscohadaBalanceSheet, buildSyscohadaIncomeStatement, balanceSheetPlacement,
} from './syscohada-statements';

export interface CashFlowLine { ref: string; label: string; total: boolean; n: number }
export interface SyscohadaCashFlow {
  lines: CashFlowLine[];
  tresorerie_bilan: number;      // BT − DT au bilan N
  ecart: number;                 // ZH − trésorerie du bilan
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const starts = (code: string, ...p: string[]) => p.some((x) => code.startsWith(x));
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);

const LABELS: [string, string, boolean][] = [
  ['ZA', 'Trésorerie nette au début de l’exercice (trésorerie actif N-1 − trésorerie passif N-1)', true],
  ['FA', 'Capacité d’autofinancement globale (CAFG)', false],
  ['FB', '− Variation de l’actif circulant HAO', false],
  ['FC', '− Variation des stocks', false],
  ['FD', '− Variation des créances', false],
  ['FE', '+ Variation du passif circulant', false],
  ['ZB', 'Flux de trésorerie provenant des activités opérationnelles (somme FA à FE)', true],
  ['FF', '− Décaissements liés aux acquisitions d’immobilisations incorporelles', false],
  ['FG', '− Décaissements liés aux acquisitions d’immobilisations corporelles', false],
  ['FH', '− Décaissements liés aux acquisitions d’immobilisations financières', false],
  ['FI', '+ Encaissements liés aux cessions d’immobilisations incorporelles et corporelles', false],
  ['FJ', '+ Encaissements liés aux cessions d’immobilisations financières', false],
  ['ZC', 'Flux de trésorerie provenant des activités d’investissement (somme FF à FJ)', true],
  ['FK', '+ Augmentations de capital par apports nouveaux', false],
  ['FL', '+ Subventions d’investissement reçues', false],
  ['FM', '− Prélèvements sur le capital', false],
  ['FN', '− Dividendes versés', false],
  ['ZD', 'Flux de trésorerie provenant des capitaux propres (somme FK à FN)', true],
  ['FO', '+ Emprunts', false],
  ['FP', '+ Autres dettes financières', false],
  ['FQ', '− Remboursements des emprunts et autres dettes financières', false],
  ['ZE', 'Flux de trésorerie provenant des capitaux étrangers (somme FO à FQ)', true],
  ['ZF', 'Flux de trésorerie provenant des activités de financement (D + E)', true],
  ['ZG', 'VARIATION DE LA TRÉSORERIE NETTE DE LA PÉRIODE (B + C + F)', true],
  ['ZH', 'Trésorerie nette à la fin de l’exercice (G + A)', true],
];

/** Regroupe les totaux par numéro de compte. */
function index(rows: AccountTotals[]) {
  const m = new Map<string, { debit: number; credit: number }>();
  for (const r of rows) {
    const x = m.get(r.code) ?? { debit: 0, credit: 0 };
    x.debit += r.debit; x.credit += r.credit;
    m.set(r.code, x);
  }
  return m;
}

/**
 * Flux d'un compte de bilan sur l'exercice : `in` = augmentation dans le
 * sens normal du compte (débit pour un actif, crédit pour une dette),
 * `out` = diminution. Mouvements si cohérents, sinon variation du solde.
 */
function accountFlows(mvIn: number, mvOut: number, opening: number, closing: number) {
  const delta = closing - opening;
  const fromMoves = { in: Math.max(0, mvIn - Math.max(0, opening)), out: mvOut };
  if (Math.abs(fromMoves.in - fromMoves.out - delta) < 0.01) return fromMoves;
  return { in: Math.max(0, delta), out: Math.max(0, -delta) };
}

export function buildSyscohadaCashFlow(
  rowsN: AccountTotals[], rowsN1: AccountTotals[],
  bs?: SyscohadaBalanceSheet, is?: SyscohadaIncomeStatement,
): SyscohadaCashFlow {
  bs = bs ?? buildSyscohadaBalanceSheet(rowsN, rowsN1);
  is = is ?? buildSyscohadaIncomeStatement(rowsN, rowsN1);
  const nIdx = index(rowsN), n1Idx = index(rowsN1);
  const codes = [...new Set([...nIdx.keys(), ...n1Idx.keys()])];
  const netN  = (c: string) => { const x = nIdx.get(c);  return x ? x.debit - x.credit : 0; };
  const netN1 = (c: string) => { const x = n1Idx.get(c); return x ? x.debit - x.credit : 0; };
  const prod  = (...p: string[]) => sum(codes.filter((c) => starts(c, ...p)), (c) => -netN(c));  // produits +, charges −

  const actifNet = (ref: string, col: 'n' | 'n1') => { const l = bs!.actif.find((a) => a.ref === ref)!; return (col === 'n' ? l.n : l.n1)?.net ?? 0; };
  const passif   = (ref: string, col: 'n' | 'n1') => { const l = bs!.passif.find((a) => a.ref === ref)!; return (col === 'n' ? l.n : l.n1) ?? 0; };
  const dActif   = (ref: string) => actifNet(ref, 'n') - actifNet(ref, 'n1');
  const dPassif  = (...refs: string[]) => sum(refs, (r) => passif(r, 'n') - passif(r, 'n1'));

  const v: Record<string, number> = {};
  const tresoN  = actifNet('BT', 'n')  - passif('DT', 'n');
  v.ZA = actifNet('BT', 'n1') - passif('DT', 'n1');

  // CAFG = résultat net + charges calculées (68, 69, 85) + VNC des cessions (81)
  //        − produits calculés (79, 86) − produits des cessions (82)
  v.FA = is.resultat_net.n - prod('68', '69', '85', '81') - prod('79', '86', '82');
  v.FB = -dActif('BA');
  v.FC = -dActif('BB');
  v.FD = -dActif('BG');
  v.FE = dPassif('DP');

  // Immobilisations (classe 2 hors 28 / 29) : acquisitions par poste
  v.FF = 0; v.FG = 0; v.FH = 0;
  for (const c of codes.filter((c) => c[0] === '2' && !/^2[89]/.test(c))) {
    const x = nIdx.get(c) ?? { debit: 0, credit: 0 };
    const f = accountFlows(x.debit, x.credit, netN1(c), netN(c));
    const ref = balanceSheetPlacement(c, 1)!.ref;
    if (['AE', 'AF', 'AG', 'AH'].includes(ref)) v.FF -= f.in;
    else if (['AR', 'AS'].includes(ref)) v.FH -= f.in;
    else v.FG -= f.in;
  }
  const cessionsFin = prod('826');
  v.FI = prod('82') - cessionsFin;
  // remboursements de prêts et dépôts (27) : diminutions encaissées
  v.FJ = cessionsFin + sum(codes.filter((c) => starts(c, '27')), (c) => {
    const x = nIdx.get(c) ?? { debit: 0, credit: 0 };
    return accountFlows(x.debit, x.credit, netN1(c), netN(c)).out;
  });

  // Capitaux propres
  const dCapital = dPassif('CA', 'CB', 'CD');
  v.FK = Math.max(0, dCapital);
  v.FM = Math.min(0, dCapital);
  v.FL = dPassif('CL') + prod('865');
  const reservesN1 = sum(['CF', 'CG', 'CH', 'CJ0', 'CJ'], (r) => passif(r, 'n1'));
  const reservesN  = sum(['CF', 'CG', 'CH', 'CJ0'], (r) => passif(r, 'n'));
  v.FN = -Math.max(0, reservesN1 - reservesN);

  // Dettes financières (16 emprunts ; 17, 18 autres) : nouveaux emprunts et remboursements
  v.FO = 0; v.FP = 0; v.FQ = 0;
  for (const c of codes.filter((c) => starts(c, '16', '17', '18'))) {
    const x = nIdx.get(c) ?? { debit: 0, credit: 0 };
    const f = accountFlows(x.credit, x.debit, -netN1(c), -netN(c));
    if (starts(c, '16')) v.FO += f.in; else v.FP += f.in;
    v.FQ -= f.out;
  }

  v.ZB = v.FA + v.FB + v.FC + v.FD + v.FE;
  v.ZC = v.FF + v.FG + v.FH + v.FI + v.FJ;
  v.ZD = v.FK + v.FL + v.FM + v.FN;
  v.ZE = v.FO + v.FP + v.FQ;
  v.ZF = v.ZD + v.ZE;
  v.ZG = v.ZB + v.ZC + v.ZF;
  v.ZH = v.ZG + v.ZA;

  return {
    lines: LABELS.map(([ref, label, total]) => ({ ref, label, total, n: round2(v[ref] || 0) })),
    tresorerie_bilan: round2(tresoN),
    ecart: round2(v.ZH - tresoN),
  };
}
