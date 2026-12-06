// ════════════════════════════════════════════════════════════
//  Lecture d'une balance des comptes (Sage 100 et autres logiciels)
//  au format Excel (.xlsx, .xls) ou CSV.
//
//  Colonnes reconnues par leur en-tête (sur une ou deux lignes, par ex.
//  « Mouvements » au-dessus de « Débit / Crédit ») :
//   • numéro de compte : « Compte », « N° compte », « Numéro »…
//   • intitulé         : « Intitulé », « Libellé »…
//   • montants         : paires Débit / Crédit. Si la balance a des
//     colonnes de soldes, on les utilise (elles cumulent à-nouveaux et
//     mouvements) ; sinon on additionne toutes les paires (antérieur +
//     mouvements de la période).
//  Les lignes de total et les comptes de regroupement (dont le montant
//  est la somme de leurs sous-comptes) sont écartés.
// ════════════════════════════════════════════════════════════
import * as XLSX from 'xlsx';
import type { AccountTotals } from './syscohada-statements';

export interface ParsedTrialBalance {
  lines    : AccountTotals[];
  warnings : string[];
  /** Date d'arrêté lue dans l'en-tête (« … au 30/09/25 »), au format AAAA-MM-JJ. */
  detected_end_date: string | null;
  /** Colonnes de montants retenues (pour le rapport d'import). */
  amount_columns: string[];
}

type Cell = string | number | boolean | Date | null | undefined;

const norm = (v: Cell) => String(v ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

/** Montant : nombre Excel, « 1 234 567,89 », « 1234.56 », « (123) », « 123- ». */
export function parseAmount(v: Cell): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v ?? '').replace(/[\s  ]/g, '');
  if (!s) return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1); }
  if (s.includes(',') && s.includes('.')) {
    // Le dernier séparateur est le séparateur décimal
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return 0;
  return neg ? -Math.abs(n) : n;
}

/** Découpe une ligne CSV en respectant les guillemets. */
function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

function decodeText(buffer: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder('windows-1252').decode(buffer);   // « CSV » d'un Excel français
  }
  return text.replace(/^﻿/, '');
}

const isSpreadsheet = (b: Buffer) =>
  (b[0] === 0x50 && b[1] === 0x4b)                                   // .xlsx (zip)
  || (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0); // .xls (OLE)

/** Lit le fichier en tableau de lignes. */
export function readRows(buffer: Buffer): Cell[][] {
  if (isSpreadsheet(buffer)) {
    const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
    // Première feuille qui contient un en-tête de balance, sinon la première
    for (const name of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, raw: true, defval: null });
      if (findHeader(rows)) return rows;
    }
    return XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  }
  const lines = decodeText(buffer).split(/\r?\n/);
  const sample = lines.slice(0, 20).join('\n');
  const count = (c: string) => sample.split(c).length - 1;
  const sep = [';', '\t', ','].sort((a, b) => count(b) - count(a))[0];
  return lines.map((l) => splitCsvLine(l, sep));
}

const RE_CODE   = /^(n[°o]?\.? ?(de )?)?(compte|cpte)s?\b|^numero( de compte)?$|^account|^code( compte)?$/;
const RE_LABEL  = /intitule|libelle|designation|label|nom du compte/;
const RE_DEBIT  = /debit/;
const RE_CREDIT = /credit/;
const RE_SOLDE  = /solde/;
const RE_TOTAL  = /^(sous[- ]?)?total|totaux|^classe \d/;

interface Header {
  dataStart : number;
  code      : number;
  label     : number;
  pairs     : { name: string; debit: number; credit: number }[];
}

/** Repère la ligne d'en-tête (et l'éventuelle ligne de regroupement au-dessus ou au-dessous). */
function findHeader(rows: Cell[][]): Header | null {
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const row = rows[r] ?? [];
    const code = row.findIndex((c) => RE_CODE.test(norm(c)));
    if (code < 0) continue;
    const labelIdx = row.findIndex((c, i) => i !== code && RE_LABEL.test(norm(c)));

    // En-tête sur deux lignes : Débit / Crédit sur la ligne suivante,
    // « Mouvements », « Soldes »… sur la ligne courante (cellules fusionnées)
    const candidates: { names: string[]; dataStart: number }[] = [];
    const width = Math.max(row.length, rows[r + 1]?.length ?? 0);
    const group = (src: Cell[], i: number) => { for (let j = i; j >= 0; j--) if (norm(src[j])) return norm(src[j]); return ''; };
    candidates.push({ names: Array.from({ length: width }, (_, i) => norm(row[i])), dataStart: r + 1 });
    if (rows[r + 1]) {
      const next = rows[r + 1];
      candidates.push({
        names: Array.from({ length: width }, (_, i) => `${norm(row[i]) || group(row, i)} ${norm(next[i])}`.trim()),
        dataStart: r + 2,
      });
    }
    if (r > 0) {
      const prev = rows[r - 1] ?? [];
      candidates.push({
        names: Array.from({ length: width }, (_, i) => `${group(prev, i)} ${norm(row[i])}`.trim()),
        dataStart: r + 1,
      });
    }

    for (const cand of candidates) {
      const debits  = cand.names.map((n, i) => (RE_DEBIT.test(n) && !RE_CREDIT.test(n) ? i : -1)).filter((i) => i >= 0 && i !== code);
      const credits = cand.names.map((n, i) => (RE_CREDIT.test(n) && !RE_DEBIT.test(n) ? i : -1)).filter((i) => i >= 0 && i !== code);
      if (!debits.length || debits.length !== credits.length) continue;
      const pairs = debits.map((d, k) => ({
        name:   cand.names[d].replace(/debit(eur|rice)?s?/, '').replace(/\s+/g, ' ').trim() || 'débit / crédit',
        debit:  d,
        credit: credits[k],
      }));
      return { dataStart: cand.dataStart, code, label: labelIdx, pairs };
    }
  }
  return null;
}

/** Date d'arrêté dans les lignes de titre : « … au 30/09/25 », « au 30/09/2025 ». */
function detectEndDate(rows: Cell[][], upTo: number): string | null {
  const text = rows.slice(0, Math.max(upTo, 1)).flat().map((c) => String(c ?? '')).join(' ');
  const m = text.match(/\bau\s+(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})\b/i);
  if (!m) return null;
  const year = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export function parseTrialBalance(buffer: Buffer): ParsedTrialBalance {
  const rows = readRows(buffer);
  const header = findHeader(rows);
  if (!header) {
    throw new Error(
      'En-têtes de la balance introuvables : le fichier doit comporter une colonne « Compte », ' +
      'une colonne « Intitulé » et des colonnes « Débit » et « Crédit » (mouvements ou soldes).',
    );
  }
  const warnings: string[] = [];

  // Soldes s'ils existent (ils cumulent tout) ; sinon somme des paires
  const soldePairs = header.pairs.filter((p) => RE_SOLDE.test(p.name));
  const pairs = soldePairs.length ? [soldePairs[soldePairs.length - 1]] : header.pairs;

  const byCode = new Map<string, AccountTotals>();
  for (let r = header.dataStart; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const rawCode = String(row[header.code] ?? '').replace(/[\s ]/g, '');
    const label   = header.label >= 0 ? String(row[header.label] ?? '').trim() : '';
    if (!rawCode && !label) continue;
    if (RE_TOTAL.test(norm(rawCode)) || RE_TOTAL.test(norm(label))) continue;
    if (!/^\d[\dA-Za-z]*$/.test(rawCode)) continue;        // ligne de titre, de pied de page…

    const debit  = pairs.reduce((s, p) => s + parseAmount(row[p.debit]), 0);
    const credit = pairs.reduce((s, p) => s + parseAmount(row[p.credit]), 0);
    const cur = byCode.get(rawCode);
    if (cur) {
      cur.debit += debit; cur.credit += credit;
      warnings.push(`Compte ${rawCode} présent plusieurs fois : montants additionnés.`);
    } else {
      byCode.set(rawCode, { code: rawCode, label, debit, credit });
    }
  }

  // Comptes de regroupement : leur solde est la somme de leurs sous-comptes
  const all = [...byCode.values()];
  const lines = all.filter((a) => {
    const children = all.filter((b) => b.code !== a.code && b.code.startsWith(a.code));
    if (!children.length) return true;
    const net = (x: AccountTotals) => x.debit - x.credit;
    const childNet = children.reduce((s, c) => s + net(c), 0);
    if (Math.abs(childNet - net(a)) < 0.5) {
      warnings.push(`Ligne ${a.code} « ${a.label} » écartée : c'est le total de ses sous-comptes.`);
      return false;
    }
    return true;
  });

  if (!lines.length) throw new Error('Aucun compte lu dans la balance.');

  return {
    lines,
    warnings,
    detected_end_date: detectEndDate(rows, header.dataStart),
    amount_columns: pairs.map((p) => p.name),
  };
}
