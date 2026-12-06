// ════════════════════════════════════════════════════════════
//  Bilan et compte de résultat SYSCOHADA révisé, par postes
//  (références AD…DZ et TA…XI de la liasse), en colonnes N et N-1.
//
//  Fonctions pures : elles reçoivent les totaux débit / crédit de
//  chaque compte sur la période et ne touchent pas à la base.
//
//  Règles de classement :
//   • chaque compte des classes 1 à 5 va dans exactement un poste du
//     bilan, chaque compte des classes 6 à 8 dans un poste du compte de
//     résultat : le bilan s'équilibre dès que la balance est équilibrée ;
//   • les comptes de tiers (classe 4) et de trésorerie (52 à 57) sont
//     classés selon le sens de leur solde, compte par compte :
//     401 débiteur → actif (BH), 411 créditeur → passif (DI),
//     52 créditeur → trésorerie-passif (DR) ;
//   • amortissements (28) et dépréciations (29, 39, 49, 59) sont
//     présentés en déduction du poste d'actif correspondant ;
//   • les virements internes (58) restent dans la trésorerie-actif,
//     quel que soit leur sens (ils devraient être soldés).
// ════════════════════════════════════════════════════════════

/** Totaux d'un compte sur une période. */
export interface AccountTotals {
  code   : string;
  label  : string;
  debit  : number;
  credit : number;
}

/** Montants d'un poste d'actif (brut, amortissements et dépréciations, net). */
export interface ActifAmounts { brut: number; amort: number; net: number }

export interface StatementAccount {
  code  : string;
  label : string;
  n     : number;          // montant signé dans le sens du poste
  n1    : number | null;
}

export interface ActifLine {
  ref     : string;
  label   : string;
  total   : boolean;
  n       : ActifAmounts;
  n1      : ActifAmounts | null;
  comptes : StatementAccount[];
}

export interface AmountLine {
  ref     : string;
  label   : string;
  total   : boolean;
  n       : number;
  n1      : number | null;
  comptes : StatementAccount[];
}

export interface SyscohadaBalanceSheet {
  actif  : ActifLine[];
  passif : AmountLine[];
  total_actif  : { n: number; n1: number | null };
  total_passif : { n: number; n1: number | null };
  is_balanced  : boolean;
  ecart        : { n: number; n1: number | null };
  /** Comptes qu'aucun poste ne reprend (classe 9 ou numéro non comptable). */
  non_classes  : StatementAccount[];
}

export interface SyscohadaIncomeStatement {
  lines        : AmountLine[];
  resultat_net : { n: number; n1: number | null };
  chiffre_affaires : { n: number; n1: number | null };
  non_classes  : StatementAccount[];
}

const round2 = (x: number) => Math.round(x * 100) / 100;

// ── Structure du bilan ───────────────────────────────────────

type Def = { ref: string; label: string; sum?: string[] };

const ACTIF: Def[] = [
  { ref: 'AD', label: 'Immobilisations incorporelles', sum: ['AE', 'AF', 'AG', 'AH'] },
  { ref: 'AE', label: 'Frais de développement et de prospection' },
  { ref: 'AF', label: 'Brevets, licences, logiciels et droits similaires' },
  { ref: 'AG', label: 'Fonds commercial et droit au bail' },
  { ref: 'AH', label: 'Autres immobilisations incorporelles' },
  { ref: 'AI', label: 'Immobilisations corporelles', sum: ['AJ', 'AK', 'AL', 'AM', 'AN'] },
  { ref: 'AJ', label: 'Terrains' },
  { ref: 'AK', label: 'Bâtiments' },
  { ref: 'AL', label: 'Aménagements, agencements et installations' },
  { ref: 'AM', label: 'Matériel, mobilier et actifs biologiques' },
  { ref: 'AN', label: 'Matériel de transport' },
  { ref: 'AP', label: 'Avances et acomptes versés sur immobilisations' },
  { ref: 'AQ', label: 'Immobilisations financières', sum: ['AR', 'AS'] },
  { ref: 'AR', label: 'Titres de participation' },
  { ref: 'AS', label: 'Autres immobilisations financières' },
  { ref: 'AZ', label: 'TOTAL ACTIF IMMOBILISÉ', sum: ['AD', 'AI', 'AP', 'AQ'] },
  { ref: 'BA', label: 'Actif circulant HAO' },
  { ref: 'BB', label: 'Stocks et encours' },
  { ref: 'BG', label: 'Créances et emplois assimilés', sum: ['BH', 'BI', 'BJ'] },
  { ref: 'BH', label: 'Fournisseurs, avances versées' },
  { ref: 'BI', label: 'Clients' },
  { ref: 'BJ', label: 'Autres créances' },
  { ref: 'BK', label: 'TOTAL ACTIF CIRCULANT', sum: ['BA', 'BB', 'BG'] },
  { ref: 'BQ', label: 'Titres de placement' },
  { ref: 'BR', label: 'Valeurs à encaisser' },
  { ref: 'BS', label: 'Banques, chèques postaux, caisse et assimilés' },
  { ref: 'BT', label: 'TOTAL TRÉSORERIE-ACTIF', sum: ['BQ', 'BR', 'BS'] },
  { ref: 'BU', label: 'Écart de conversion-Actif' },
  { ref: 'BZ', label: 'TOTAL GÉNÉRAL ACTIF', sum: ['AZ', 'BK', 'BT', 'BU'] },
];

const PASSIF: Def[] = [
  { ref: 'CA', label: 'Capital' },
  { ref: 'CB', label: 'Apporteurs capital non appelé (−)' },
  { ref: 'CD', label: 'Primes liées au capital social' },
  { ref: 'CE', label: 'Écarts de réévaluation' },
  { ref: 'CF', label: 'Réserves indisponibles' },
  { ref: 'CG', label: 'Réserves libres' },
  { ref: 'CH', label: 'Report à nouveau (+ ou −)' },
  { ref: 'CJ0', label: 'Résultat en instance d’affectation (compte 13)' },
  { ref: 'CJ', label: 'Résultat net de la période (bénéfice + ou perte −)' },
  { ref: 'CL', label: 'Subventions d’investissement' },
  { ref: 'CM', label: 'Provisions réglementées' },
  { ref: 'CP', label: 'TOTAL CAPITAUX PROPRES ET RESSOURCES ASSIMILÉES', sum: ['CA', 'CB', 'CD', 'CE', 'CF', 'CG', 'CH', 'CJ0', 'CJ', 'CL', 'CM'] },
  { ref: 'DA', label: 'Emprunts et dettes financières diverses' },
  { ref: 'DB', label: 'Dettes de location-acquisition' },
  { ref: 'DC', label: 'Provisions pour risques et charges' },
  { ref: 'DD', label: 'TOTAL DETTES FINANCIÈRES ET RESSOURCES ASSIMILÉES', sum: ['DA', 'DB', 'DC'] },
  { ref: 'DF', label: 'TOTAL RESSOURCES STABLES', sum: ['CP', 'DD'] },
  { ref: 'DH', label: 'Dettes circulantes HAO' },
  { ref: 'DI', label: 'Clients, avances reçues' },
  { ref: 'DJ', label: 'Fournisseurs d’exploitation' },
  { ref: 'DK', label: 'Dettes fiscales et sociales' },
  { ref: 'DM', label: 'Autres dettes' },
  { ref: 'DN', label: 'Provisions pour risques à court terme' },
  { ref: 'DP', label: 'TOTAL PASSIF CIRCULANT', sum: ['DH', 'DI', 'DJ', 'DK', 'DM', 'DN'] },
  { ref: 'DR', label: 'Banques, établissements financiers et crédits de trésorerie' },
  { ref: 'DT', label: 'TOTAL TRÉSORERIE-PASSIF', sum: ['DR'] },
  { ref: 'DV', label: 'Écart de conversion-Passif' },
  { ref: 'DZ', label: 'TOTAL GÉNÉRAL PASSIF', sum: ['DF', 'DP', 'DT', 'DV'] },
];

// ── Structure du compte de résultat ──────────────────────────
//  Produits en positif, charges en négatif (montant = crédit − débit).

const RESULTAT: Def[] = [
  { ref: 'TA', label: 'Ventes de marchandises' },
  { ref: 'RA', label: 'Achats de marchandises' },
  { ref: 'RB', label: 'Variation de stocks de marchandises' },
  { ref: 'XA', label: 'MARGE COMMERCIALE', sum: ['TA', 'RA', 'RB'] },
  { ref: 'TB', label: 'Ventes de produits fabriqués' },
  { ref: 'TC', label: 'Travaux, services vendus' },
  { ref: 'TD', label: 'Produits accessoires' },
  { ref: 'XB', label: 'CHIFFRE D’AFFAIRES', sum: ['TA', 'TB', 'TC', 'TD'] },
  { ref: 'TE', label: 'Production stockée (ou déstockage)' },
  { ref: 'TF', label: 'Production immobilisée' },
  { ref: 'TG', label: 'Subventions d’exploitation' },
  { ref: 'TH', label: 'Autres produits' },
  { ref: 'TI', label: 'Transferts de charges d’exploitation' },
  { ref: 'RC', label: 'Achats de matières premières et fournitures liées' },
  { ref: 'RD', label: 'Variation de stocks de matières premières et fournitures liées' },
  { ref: 'RE', label: 'Autres achats' },
  { ref: 'RF', label: 'Variation de stocks d’autres approvisionnements' },
  { ref: 'RG', label: 'Transports' },
  { ref: 'RH', label: 'Services extérieurs' },
  { ref: 'RI', label: 'Impôts et taxes' },
  { ref: 'RJ', label: 'Autres charges' },
  { ref: 'XC', label: 'VALEUR AJOUTÉE', sum: ['XB', 'RA', 'RB', 'TE', 'TF', 'TG', 'TH', 'TI', 'RC', 'RD', 'RE', 'RF', 'RG', 'RH', 'RI', 'RJ'] },
  { ref: 'RK', label: 'Charges de personnel' },
  { ref: 'XD', label: 'EXCÉDENT BRUT D’EXPLOITATION', sum: ['XC', 'RK'] },
  { ref: 'TJ', label: 'Reprises d’amortissements, provisions et dépréciations' },
  { ref: 'RL', label: 'Dotations aux amortissements, aux provisions et dépréciations' },
  { ref: 'XE', label: 'RÉSULTAT D’EXPLOITATION', sum: ['XD', 'TJ', 'RL'] },
  { ref: 'TK', label: 'Revenus financiers et assimilés' },
  { ref: 'TL', label: 'Reprises de provisions et dépréciations financières' },
  { ref: 'TM', label: 'Transferts de charges financières' },
  { ref: 'RM', label: 'Frais financiers et charges assimilées' },
  { ref: 'RN', label: 'Dotations aux provisions et aux dépréciations financières' },
  { ref: 'XF', label: 'RÉSULTAT FINANCIER', sum: ['TK', 'TL', 'TM', 'RM', 'RN'] },
  { ref: 'XG', label: 'RÉSULTAT DES ACTIVITÉS ORDINAIRES', sum: ['XE', 'XF'] },
  { ref: 'TN', label: 'Produits des cessions d’immobilisations' },
  { ref: 'TO', label: 'Autres produits HAO' },
  { ref: 'RO', label: 'Valeurs comptables des cessions d’immobilisations' },
  { ref: 'RP', label: 'Autres charges HAO' },
  { ref: 'XH', label: 'RÉSULTAT HORS ACTIVITÉS ORDINAIRES', sum: ['TN', 'TO', 'RO', 'RP'] },
  { ref: 'RQ', label: 'Participation des travailleurs' },
  { ref: 'RS', label: 'Impôts sur le résultat' },
  { ref: 'XI', label: 'RÉSULTAT NET', sum: ['XG', 'XH', 'RQ', 'RS'] },
];

// ── Classement d'un compte ───────────────────────────────────

export interface BalanceSheetPlacement {
  side   : 'actif' | 'passif';
  ref    : string;
  /** Actif seulement : amortissement / dépréciation (colonne Amort.) */
  contra : boolean;
}

const starts = (code: string, ...prefixes: string[]) => prefixes.some((p) => code.startsWith(p));

/** Poste d'actif d'une immobilisation (classe 2, hors 28 / 29). */
function immoRef(code: string): string {
  if (starts(code, '211')) return 'AE';
  if (starts(code, '212', '213', '214')) return 'AF';
  if (starts(code, '215', '216')) return 'AG';
  if (starts(code, '20', '21')) return 'AH';
  if (starts(code, '22')) return 'AJ';
  if (starts(code, '234', '235', '238')) return 'AL';
  if (starts(code, '23')) return 'AK';
  if (starts(code, '245')) return 'AN';
  if (starts(code, '24')) return 'AM';
  if (starts(code, '25')) return 'AP';
  if (starts(code, '26')) return 'AR';
  return 'AS';                                              // 27 et autres
}

/**
 * Poste du bilan d'un compte des classes 1 à 5, selon son numéro et le
 * sens de son solde (`net` = débit − crédit). `null` : compte hors bilan
 * (classes 6 à 9).
 */
export function balanceSheetPlacement(code: string, net: number): BalanceSheetPlacement | null {
  const A = (ref: string, contra = false): BalanceSheetPlacement => ({ side: 'actif', ref, contra });
  const P = (ref: string): BalanceSheetPlacement => ({ side: 'passif', ref, contra: false });
  const debiteur = net > 0;

  switch (code[0]) {
    case '1':
      if (starts(code, '109')) return P('CB');
      if (starts(code, '105')) return P('CD');
      if (starts(code, '106')) return P('CE');
      if (starts(code, '10')) return P('CA');
      if (starts(code, '111', '112', '113')) return P('CF');
      if (starts(code, '11')) return P('CG');
      if (starts(code, '12')) return P('CH');
      if (starts(code, '13')) return P('CJ0');
      if (starts(code, '14')) return P('CL');
      if (starts(code, '15')) return P('CM');
      if (starts(code, '17')) return P('DB');
      if (starts(code, '19')) return P('DC');
      return P('DA');                                       // 16, 18
    case '2':
      // 28X amortissements, 29X dépréciations : en déduction du poste 2X
      if (/^2[89]/.test(code)) return A(immoRef('2' + code.slice(2)), true);
      return A(immoRef(code));
    case '3':
      return A('BB', starts(code, '39'));
    case '4':
      if (starts(code, '478')) return A('BU');
      if (starts(code, '479')) return P('DV');
      if (starts(code, '499')) return P('DN');
      if (starts(code, '490')) return A('BH', true);
      if (starts(code, '491')) return A('BI', true);
      if (starts(code, '49')) return A('BJ', true);
      if (starts(code, '48')) return debiteur ? A('BA') : P('DH');
      if (starts(code, '40')) return debiteur ? A('BH') : P('DJ');
      if (starts(code, '41')) return debiteur ? A('BI') : P('DI');
      if (starts(code, '42', '43', '44')) return debiteur ? A('BJ') : P('DK');
      return debiteur ? A('BJ') : P('DM');                  // 45, 46, 47
    case '5':
      if (starts(code, '590')) return A('BQ', true);
      if (starts(code, '591')) return A('BR', true);
      if (starts(code, '59')) return A('BS', true);
      if (starts(code, '50')) return A('BQ');
      if (starts(code, '51')) return A('BR');
      if (starts(code, '58')) return A('BS');               // virements internes : en déduction s'ils sont créditeurs
      return debiteur ? A('BS') : P('DR');                  // 52 à 57
    default:
      return null;
  }
}

/** Poste du compte de résultat d'un compte des classes 6 à 8 (`null` sinon). */
export function incomeStatementRef(code: string): string | null {
  switch (code[0]) {
    case '6':
      if (starts(code, '601', '6091')) return 'RA';
      if (starts(code, '6031')) return 'RB';
      if (starts(code, '602', '6092')) return 'RC';
      if (starts(code, '6032')) return 'RD';
      if (starts(code, '603')) return 'RF';
      if (starts(code, '60')) return 'RE';
      if (starts(code, '61')) return 'RG';
      if (starts(code, '62', '63')) return 'RH';
      if (starts(code, '64')) return 'RI';
      if (starts(code, '66')) return 'RK';
      if (starts(code, '67')) return 'RM';
      if (starts(code, '687', '697')) return 'RN';
      if (starts(code, '68', '69')) return 'RL';
      return 'RJ';                                          // 65 et autres
    case '7':
      if (starts(code, '701')) return 'TA';
      if (starts(code, '702', '703', '704')) return 'TB';
      if (starts(code, '707')) return 'TD';
      if (starts(code, '70')) return 'TC';
      if (starts(code, '71')) return 'TG';
      if (starts(code, '72')) return 'TF';
      if (starts(code, '73')) return 'TE';
      if (starts(code, '77')) return 'TK';
      if (starts(code, '787')) return 'TM';
      if (starts(code, '78')) return 'TI';
      if (starts(code, '797')) return 'TL';
      if (starts(code, '79')) return 'TJ';
      return 'TH';                                          // 75 et autres
    case '8':
      if (starts(code, '81')) return 'RO';
      if (starts(code, '82')) return 'TN';
      if (starts(code, '87')) return 'RQ';
      if (starts(code, '89')) return 'RS';
      return ['1', '3', '5', '7', '9'].includes(code[1]) ? 'RP' : 'TO';
    default:
      return null;
  }
}

/** Résultat net (produits − charges) des classes 6 à 8. */
export function netResult(balances: AccountTotals[]): number {
  return round2(balances
    .filter((b) => incomeStatementRef(b.code) !== null)
    .reduce((s, b) => s + b.credit - b.debit, 0));
}

// ── Construction ─────────────────────────────────────────────

/** Regroupe les lignes d'un même numéro (sous-comptes homonymes, doublons). */
function byCode(balances: AccountTotals[]): AccountTotals[] {
  const map = new Map<string, AccountTotals>();
  for (const b of balances) {
    const code = b.code.trim();
    const cur = map.get(code);
    if (cur) { cur.debit += b.debit; cur.credit += b.credit; }
    else map.set(code, { code, label: b.label, debit: b.debit, credit: b.credit });
  }
  return [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
}

type Bucket = { brut: number; amort: number; comptes: Map<string, StatementAccount> };

function fillBalanceSheet(balances: AccountTotals[]) {
  const actif  = new Map<string, Bucket>();
  const passif = new Map<string, Bucket>();
  const non_classes: AccountTotals[] = [];
  const get = (m: Map<string, Bucket>, ref: string) => {
    if (!m.has(ref)) m.set(ref, { brut: 0, amort: 0, comptes: new Map() });
    return m.get(ref)!;
  };

  for (const b of byCode(balances)) {
    const net = round2(b.debit - b.credit);
    if (Math.abs(net) < 0.005) continue;
    const place = balanceSheetPlacement(b.code, net);
    if (!place) {
      if (incomeStatementRef(b.code) === null) non_classes.push(b);
      continue;
    }
    if (place.side === 'actif') {
      const bucket = get(actif, place.ref);
      // Amortissements / dépréciations : montant positif en colonne Amort.
      if (place.contra) bucket.amort -= net; else bucket.brut += net;
      bucket.comptes.set(b.code, { code: b.code, label: b.label, n: place.contra ? -net : net, n1: null });
    } else {
      const bucket = get(passif, place.ref);
      bucket.brut -= net;
      bucket.comptes.set(b.code, { code: b.code, label: b.label, n: -net, n1: null });
    }
  }

  const result = netResult(balances);
  if (Math.abs(result) >= 0.005) get(passif, 'CJ').brut += result;

  return { actif, passif, non_classes };
}

/** Valeur de chaque poste ; un total peut précéder ses composants (AD avant AE…AH). */
function computeTotals<T>(defs: Def[], leaf: (ref: string) => T, add: (a: T, b: T) => T, zero: () => T) {
  const byRef = new Map(defs.map((d) => [d.ref, d]));
  const values = new Map<string, T>();
  const value = (ref: string): T => {
    if (values.has(ref)) return values.get(ref)!;
    const d = byRef.get(ref)!;
    const v = d.sum ? d.sum.reduce((acc, r) => add(acc, value(r)), zero()) : leaf(ref);
    values.set(ref, v);
    return v;
  };
  for (const d of defs) value(d.ref);
  return values;
}

function mergeAccounts(n?: Map<string, StatementAccount>, n1?: Map<string, StatementAccount>, hasN1 = false): StatementAccount[] {
  const out = new Map<string, StatementAccount>();
  for (const a of n?.values() ?? []) out.set(a.code, { ...a, n: round2(a.n), n1: hasN1 ? 0 : null });
  for (const a of n1?.values() ?? []) {
    const cur = out.get(a.code);
    if (cur) cur.n1 = round2(a.n);
    else out.set(a.code, { code: a.code, label: a.label, n: 0, n1: round2(a.n) });
  }
  return [...out.values()].sort((a, b) => a.code.localeCompare(b.code));
}

const toStatementAccount = (b: AccountTotals): StatementAccount =>
  ({ code: b.code, label: b.label, n: round2(b.debit - b.credit), n1: null });

/**
 * Bilan SYSCOHADA révisé. `n` : totaux des comptes depuis le début de
 * l'exercice jusqu'à la date d'arrêté ; `n1` (facultatif) : idem à la date
 * d'arrêté de la période de comparaison.
 */
export function buildSyscohadaBalanceSheet(n: AccountTotals[], n1?: AccountTotals[] | null): SyscohadaBalanceSheet {
  const hasN1 = !!n1;
  const fN  = fillBalanceSheet(n);
  const fN1 = hasN1 ? fillBalanceSheet(n1!) : null;

  const actifValues = (f: ReturnType<typeof fillBalanceSheet>) => computeTotals<ActifAmounts>(
    ACTIF,
    (ref) => {
      const b = f.actif.get(ref);
      return b ? { brut: b.brut, amort: b.amort, net: b.brut - b.amort } : { brut: 0, amort: 0, net: 0 };
    },
    (a, b) => ({ brut: a.brut + b.brut, amort: a.amort + b.amort, net: a.net + b.net }),
    () => ({ brut: 0, amort: 0, net: 0 }),
  );
  const passifValues = (f: ReturnType<typeof fillBalanceSheet>) => computeTotals<number>(
    PASSIF, (ref) => f.passif.get(ref)?.brut ?? 0, (a, b) => a + b, () => 0,
  );

  const aN = actifValues(fN), aN1 = fN1 ? actifValues(fN1) : null;
  const pN = passifValues(fN), pN1 = fN1 ? passifValues(fN1) : null;
  const r = (x: ActifAmounts): ActifAmounts => ({ brut: round2(x.brut), amort: round2(x.amort), net: round2(x.net) });

  const actif: ActifLine[] = ACTIF.map((d) => ({
    ref: d.ref, label: d.label, total: !!d.sum,
    n: r(aN.get(d.ref)!), n1: aN1 ? r(aN1.get(d.ref)!) : null,
    comptes: d.sum ? [] : mergeAccounts(fN.actif.get(d.ref)?.comptes, fN1?.actif.get(d.ref)?.comptes, hasN1),
  }));
  const passif: AmountLine[] = PASSIF.map((d) => ({
    ref: d.ref, label: d.label, total: !!d.sum,
    n: round2(pN.get(d.ref)!), n1: pN1 ? round2(pN1.get(d.ref)!) : null,
    comptes: d.sum ? [] : mergeAccounts(fN.passif.get(d.ref)?.comptes, fN1?.passif.get(d.ref)?.comptes, hasN1),
  }));

  const totA = { n: round2(aN.get('BZ')!.net), n1: aN1 ? round2(aN1.get('BZ')!.net) : null };
  const totP = { n: round2(pN.get('DZ')!), n1: pN1 ? round2(pN1.get('DZ')!) : null };
  const ecart = {
    n:  round2(totA.n - totP.n),
    n1: totA.n1 !== null && totP.n1 !== null ? round2(totA.n1 - totP.n1) : null,
  };

  return {
    actif, passif,
    total_actif: totA, total_passif: totP,
    ecart,
    is_balanced: Math.abs(ecart.n) < 0.01 && (ecart.n1 === null || Math.abs(ecart.n1) < 0.01),
    non_classes: [...fN.non_classes, ...(fN1?.non_classes ?? [])].map(toStatementAccount),
  };
}

function fillIncome(balances: AccountTotals[]) {
  const buckets = new Map<string, { amount: number; comptes: Map<string, StatementAccount> }>();
  const non_classes: AccountTotals[] = [];
  for (const b of byCode(balances)) {
    const amount = round2(b.credit - b.debit);
    if (Math.abs(amount) < 0.005) continue;
    const ref = incomeStatementRef(b.code);
    if (!ref) {
      if (balanceSheetPlacement(b.code, -amount) === null) non_classes.push(b);
      continue;
    }
    if (!buckets.has(ref)) buckets.set(ref, { amount: 0, comptes: new Map() });
    const bucket = buckets.get(ref)!;
    bucket.amount += amount;
    bucket.comptes.set(b.code, { code: b.code, label: b.label, n: amount, n1: null });
  }
  return { buckets, non_classes };
}

/**
 * Compte de résultat SYSCOHADA révisé (produits +, charges −) sur la
 * période `n`, avec la colonne N-1 si `n1` est fourni.
 */
export function buildSyscohadaIncomeStatement(n: AccountTotals[], n1?: AccountTotals[] | null): SyscohadaIncomeStatement {
  const hasN1 = !!n1;
  const fN = fillIncome(n), fN1 = hasN1 ? fillIncome(n1!) : null;
  const values = (f: ReturnType<typeof fillIncome>) =>
    computeTotals<number>(RESULTAT, (ref) => f.buckets.get(ref)?.amount ?? 0, (a, b) => a + b, () => 0);
  const vN = values(fN), vN1 = fN1 ? values(fN1) : null;

  const lines: AmountLine[] = RESULTAT.map((d) => ({
    ref: d.ref, label: d.label, total: !!d.sum,
    n: round2(vN.get(d.ref)!), n1: vN1 ? round2(vN1.get(d.ref)!) : null,
    comptes: d.sum ? [] : mergeAccounts(fN.buckets.get(d.ref)?.comptes, fN1?.buckets.get(d.ref)?.comptes, hasN1),
  }));

  return {
    lines,
    resultat_net:     { n: round2(vN.get('XI')!), n1: vN1 ? round2(vN1.get('XI')!) : null },
    chiffre_affaires: { n: round2(vN.get('XB')!), n1: vN1 ? round2(vN1.get('XB')!) : null },
    non_classes: [...fN.non_classes, ...(fN1?.non_classes ?? [])].map(toStatementAccount),
  };
}
