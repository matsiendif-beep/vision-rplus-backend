// ── tax/dsf-workbook.ts ─────────────────────────────────────
//  DSF SYSCOHADA révisé (système normal) au format de la liasse :
//  fiche d'identification, bilan actif, bilan passif, compte de
//  résultat (références AD…DZ, TA…XI et renvois aux notes), tableau
//  des flux de trésorerie (ZA…ZH, si l'exercice N-1 existe), puis
//  le détail des comptes par poste et les contrôles de cohérence.
//  Mise en page propre à Vision R+ (aucun fichier tiers repris).
// ─────────────────────────────────────────────────────────────
import ExcelJS from 'exceljs';
import type { SyscohadaBalanceSheet, SyscohadaIncomeStatement } from '../journal/syscohada-statements';
import type { SyscohadaCashFlow } from '../journal/syscohada-cashflow';

export interface DsfIdentity {
  denomination : string;
  sigle?       : string | null;
  adresse?     : string | null;
  nif?         : string | null;
  rccm?        : string | null;
  pays         : string;
  devise       : string;
  exerciceDebut: Date;
  exerciceFin  : Date;
  exerciceN1Fin?: Date | null;
}

/** Renvois aux notes annexes, comme sur la liasse officielle. */
export const NOTES: Record<string, string> = {
  AD: '3', AI: '3', AP: '3', AQ: '4', BA: '5', BB: '6', BH: '17', BI: '7', BJ: '8',
  BQ: '9', BR: '10', BS: '11', BU: '12',
  CA: '13', CB: '13', CD: '14', CE: '3e', CF: '14', CG: '14', CH: '14', CL: '15', CM: '15',
  DA: '16', DB: '16', DC: '16', DH: '5', DI: '7', DJ: '17', DK: '18', DM: '19', DN: '19', DR: '20', DV: '12',
  TA: '21', RA: '22', RB: '6', TB: '21', TC: '21', TD: '21', TE: '6', TF: '21', TG: '21', TH: '21', TI: '12',
  RC: '22', RD: '6', RE: '22', RF: '6', RG: '23', RH: '24', RI: '25', RJ: '26', RK: '27',
  TJ: '28', RL: '3C&28', TK: '29', TL: '28', TM: '12', RM: '29', RN: '3C&28',
  TN: '3D', TO: '30', RO: '3D', RP: '30', RQ: '30', RS: '37',
};

const NAVY = 'FF1A2744';
const GREY = 'FFE8ECF3';
const MONEY = '#,##0;[Red]-#,##0;"-"';
const thin = { style: 'thin' as const, color: { argb: 'FF94A3B8' } };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const frDate = (d?: Date | null) => (d ? d.toISOString().slice(0, 10).split('-').reverse().join('/') : '');
const months = (a: Date, b: Date) =>
  (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth()) + (b.getUTCDate() >= a.getUTCDate() - 1 ? 1 : 0);

function header(ws: ExcelJS.Worksheet, title: string, id: DsfIdentity, width: number) {
  ws.mergeCells(1, 1, 1, width);
  const t = ws.getCell(1, 1);
  t.value = title; t.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  t.alignment = { horizontal: 'center', vertical: 'middle' }; ws.getRow(1).height = 24;
  const rows: [string, string, string, string][] = [
    ['Dénomination de l\'entreprise :', id.denomination, 'Exercice clos le :', frDate(id.exerciceFin)],
    ['Sigle usuel :', id.sigle ?? '', 'Durée en mois :', String(months(id.exerciceDebut, id.exerciceFin))],
    ['Adresse :', id.adresse ?? '', 'Devise :', id.devise],
    ['Numéro d\'identification fiscale (NIF) :', id.nif ?? '', 'RCCM :', id.rccm ?? ''],
  ];
  rows.forEach((r, i) => {
    const row = ws.getRow(2 + i);
    row.getCell(1).value = r[0]; row.getCell(1).font = { bold: true, size: 9 };
    row.getCell(2).value = r[1]; row.getCell(2).font = { size: 9 };
    row.getCell(width - 1).value = r[2]; row.getCell(width - 1).font = { bold: true, size: 9 };
    row.getCell(width).value = r[3]; row.getCell(width).font = { size: 9 };
  });
}

function tableHead(ws: ExcelJS.Worksheet, rowNo: number, labels: string[]) {
  const row = ws.getRow(rowNo);
  labels.forEach((l, i) => {
    const c = row.getCell(i + 1);
    c.value = l; c.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = border;
  });
  row.height = 30;
}

function bodyRow(ws: ExcelJS.Worksheet, values: (string | number | null)[], total: boolean, moneyFrom: number) {
  const row = ws.addRow(values);
  row.eachCell({ includeEmpty: true }, (c, col) => {
    c.border = border; c.font = { size: 9, bold: total };
    if (col >= moneyFrom) { c.numFmt = MONEY; c.alignment = { horizontal: 'right' }; }
    if (col === 1 || col === 3) c.alignment = { horizontal: 'center' };
    if (total) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREY } };
  });
}

const r0 = (x: number | null | undefined) => (x == null ? null : Math.round(x));
const show = (ref: string, n: number, n1: number | null) => ref !== 'CJ0' || n !== 0 || (n1 ?? 0) !== 0;

export async function buildDsfWorkbook(
  id: DsfIdentity, bilan: SyscohadaBalanceSheet, cr: SyscohadaIncomeStatement, tft?: SyscohadaCashFlow | null,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Vision R+'; wb.created = new Date();
  const colN  = `EXERCICE AU ${frDate(id.exerciceFin)}`;
  const colN1 = id.exerciceN1Fin ? `EXERCICE AU ${frDate(id.exerciceN1Fin)}` : 'EXERCICE N-1';
  const page = { paperSize: 9 as const, orientation: 'portrait' as const, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // ── Fiche d'identification ──
  const r1 = wb.addWorksheet('Fiche R1', { pageSetup: page });
  r1.columns = [{ width: 42 }, { width: 50 }];
  r1.mergeCells('A1:B1');
  Object.assign(r1.getCell('A1'), { value: 'DÉCLARATION STATISTIQUE ET FISCALE — SYSCOHADA RÉVISÉ (SYSTÈME NORMAL)' });
  r1.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  r1.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  r1.getRow(1).height = 26;
  const ident: [string, string][] = [
    ['Dénomination sociale', id.denomination], ['Sigle usuel', id.sigle ?? ''], ['Adresse', id.adresse ?? ''],
    ['Pays', id.pays], ['Numéro d\'identification fiscale (NIF)', id.nif ?? ''], ['RCCM', id.rccm ?? ''],
    ['Exercice ouvert le', frDate(id.exerciceDebut)], ['Exercice clos le', frDate(id.exerciceFin)],
    ['Durée (en mois)', String(months(id.exerciceDebut, id.exerciceFin))], ['Devise', id.devise],
    ['Exercice précédent clos le', frDate(id.exerciceN1Fin)],
  ];
  ident.forEach(([k, v]) => { const row = r1.addRow([k, v]); row.getCell(1).font = { bold: true, size: 10 };
    row.eachCell((c) => { c.border = border; }); });
  r1.addRow([]);
  r1.addRow(['Établi avec Vision R+ le ' + frDate(new Date()) + '. À relire et compléter (fiches R2 à R4, notes annexes) avant dépôt.']).getCell(1).font = { italic: true, size: 9 };

  // ── Bilan actif ──
  const ba = wb.addWorksheet('Bilan actif', { pageSetup: page });
  ba.columns = [{ width: 6 }, { width: 46 }, { width: 7 }, { width: 17 }, { width: 17 }, { width: 17 }, { width: 17 }];
  header(ba, 'BILAN — ACTIF', id, 7);
  tableHead(ba, 7, ['REF', 'ACTIF', 'NOTE', `${colN}\nBRUT`, 'AMORT. ET DÉPRÉC.', 'NET', `${colN1}\nNET`]);
  for (const l of bilan.actif) {
    bodyRow(ba, [l.ref, l.label, NOTES[l.ref] ?? '', r0(l.n.brut), r0(l.n.amort), r0(l.n.net), r0(l.n1?.net)], l.total, 4);
  }

  // ── Bilan passif ──
  const bp = wb.addWorksheet('Bilan passif', { pageSetup: page });
  bp.columns = [{ width: 6 }, { width: 52 }, { width: 7 }, { width: 19 }, { width: 19 }];
  header(bp, 'BILAN — PASSIF', id, 5);
  tableHead(bp, 7, ['REF', 'PASSIF', 'NOTE', `${colN}\nNET`, `${colN1}\nNET`]);
  for (const l of bilan.passif) {
    if (!show(l.ref, l.n, l.n1)) continue;
    bodyRow(bp, [l.ref, l.label, NOTES[l.ref] ?? '', r0(l.n), r0(l.n1)], l.total, 4);
  }

  // ── Compte de résultat ──
  const c = wb.addWorksheet('Compte de résultat', { pageSetup: page });
  c.columns = [{ width: 6 }, { width: 54 }, { width: 7 }, { width: 19 }, { width: 19 }];
  header(c, 'COMPTE DE RÉSULTAT', id, 5);
  tableHead(c, 7, ['REF', 'LIBELLÉS', 'NOTE', `${colN}\nNET`, `${colN1}\nNET`]);
  for (const l of cr.lines) bodyRow(c, [l.ref, l.label, NOTES[l.ref] ?? '', r0(l.n), r0(l.n1)], l.total, 4);

  // ── Tableau des flux de trésorerie (méthode indirecte) ──
  const f = wb.addWorksheet('Tableau des flux', { pageSetup: page });
  f.columns = [{ width: 6 }, { width: 70 }, { width: 7 }, { width: 19 }];
  header(f, 'TABLEAU DES FLUX DE TRÉSORERIE', id, 4);
  tableHead(f, 7, ['REF', 'LIBELLÉS', 'NOTE', `${colN}`]);
  if (tft) {
    for (const l of tft.lines) bodyRow(f, [l.ref, l.label, '', r0(l.n)], l.total, 4);
  } else {
    f.addRow([]);
    f.addRow(['', 'Non calculé : le tableau des flux compare l’exercice à l’exercice précédent (N-1). Créez ou importez la balance N-1 dans Vision R+.']).getCell(2).font = { italic: true, size: 9 };
  }

  // ── Détail des comptes par poste (justification pour le cabinet) ──
  const d = wb.addWorksheet('Détail par poste');
  d.columns = [{ width: 9 }, { width: 10 }, { width: 14 }, { width: 46 }, { width: 18 }, { width: 18 }];
  tableHead(d, 1, ['ÉTAT', 'REF', 'COMPTE', 'LIBELLÉ', 'N', 'N-1']);
  const detail = (etat: string, lines: { ref: string; comptes: { code: string; label: string; n: number; n1: number | null }[] }[]) => {
    for (const l of lines) for (const a of l.comptes) bodyRow(d, [etat, l.ref, a.code, a.label, r0(a.n), r0(a.n1)], false, 5);
  };
  detail('Actif', bilan.actif); detail('Passif', bilan.passif); detail('Résultat', cr.lines);
  if (bilan.non_classes.length) {
    for (const a of bilan.non_classes) bodyRow(d, ['Non classé', '—', a.code, a.label, r0(a.n), r0(a.n1)], false, 5);
  }

  // ── Contrôles ──
  const k = wb.addWorksheet('Contrôles');
  k.columns = [{ width: 58 }, { width: 19 }, { width: 19 }, { width: 10 }];
  tableHead(k, 1, ['CONTRÔLE', 'N', 'N-1', 'ÉTAT']);
  const refPassif = (ref: string) => bilan.passif.find((l) => l.ref === ref);
  const cj = refPassif('CJ');
  const checks: [string, number, number | null][] = [
    ['Total actif (BZ) − total passif (DZ) = 0', bilan.ecart.n, bilan.ecart.n1],
    ['Résultat du bilan (CJ) − résultat du compte de résultat (XI) = 0',
      (cj?.n ?? 0) - cr.resultat_net.n, cr.resultat_net.n1 == null ? null : (cj?.n1 ?? 0) - cr.resultat_net.n1],
    ['Comptes non repris dans un poste (à affecter)', bilan.non_classes.length + cr.non_classes.length, null],
  ];
  if (tft) checks.push(['Tableau des flux : trésorerie de fin (ZH) − trésorerie du bilan (BT − DT) = 0', tft.ecart, null]);
  for (const [label, n, n1] of checks) {
    const ok = Math.abs(n) < 1 && (n1 == null || Math.abs(n1) < 1);
    bodyRow(k, [label, r0(n), r0(n1), ok ? 'OK' : 'À REVOIR'], false, 2);
    const cell = k.getRow(k.rowCount).getCell(4);
    cell.font = { bold: true, size: 9, color: { argb: ok ? 'FF15803D' : 'FFB91C1C' } };
    cell.alignment = { horizontal: 'center' };
  }

  if (!tft) bodyRow(k, ['Tableau des flux : non calculé (exercice N-1 absent)', null, null, 'N-1 ?'], false, 2);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
