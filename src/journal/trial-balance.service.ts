// ════════════════════════════════════════════════════════════
//  Import d'une balance des comptes dans un exercice choisi
//
//  La balance devient UNE écriture de soldes (journal OD, validée),
//  datée de l'arrêté de la balance : une ligne par compte, au débit si
//  le solde est débiteur, au crédit s'il est créditeur. Les états
//  financiers de l'exercice à cette date reproduisent donc la balance.
//
//  • Comptes : numéro exact du plan de l'entreprise ; à défaut, le
//    compte Sage est créé comme sous-compte du compte le plus long dont
//    il prolonge le numéro (401100 → sous-compte de 401), avec son
//    intitulé Sage, ce qui garde le détail par tiers (et le classement
//    selon le sens du solde, compte par compte). Les numéros qui ne
//    prolongent aucun compte du plan sont « non reconnus » : rien n'est
//    enregistré tant qu'il en reste.
//  • Un exercice porte au plus une balance importée : un nouvel import
//    remplace le précédent.
// ════════════════════════════════════════════════════════════
import {
  BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PlanLimitsService } from '../common/plan/plan-limits.service';
import { ALLOWED_CLASSES, PlanSystem } from '../accounting-plans';
import { parseTrialBalance } from './trial-balance.parser';
import { netResult } from './syscohada-statements';

/** Préfixe de la référence des écritures de soldes issues d'un import de balance. */
export const BALANCE_IMPORT_REF = 'BAL-IMPORT-';

export interface TrialBalanceImportReport {
  imported          : boolean;
  dry_run           : boolean;
  /** Motif quand rien n'a été enregistré. */
  reason            : string | null;
  fiscal_year_id    : string;
  entry_id          : string | null;
  reference         : string;
  date              : string;
  accounts_read     : number;
  lines             : number;
  total_debit       : number;
  total_credit      : number;
  ecart             : number;
  /** Résultat (classes 6 à 8) que donne la balance. */
  resultat          : number;
  /** Colonnes de montants retenues dans le fichier. */
  amount_columns    : string[];
  created_accounts  : { code: string; label: string; parent_code: string }[];
  unrecognized      : { code: string; label: string; debit: number; credit: number; solde: number }[];
  replaced          : { entry_id: string; date: string } | null;
  /** Écritures validées de l'exercice jusqu'à cette date, autres que la balance (comptées en double). */
  other_entries     : number;
  warnings          : string[];
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const frDay  = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

@Injectable()
export class TrialBalanceService {
  private readonly logger = new Logger(TrialBalanceService.name);

  constructor(
    private prisma:  PrismaService,
    private limits:  PlanLimitsService,
  ) {}

  async importBalance(
    companyId    : string,
    userId       : string,
    fiscalYearId : string,
    buffer       : Buffer,
    opts         : { date?: string; dry_run?: boolean; filename?: string } = {},
  ): Promise<TrialBalanceImportReport> {
    const fy = await this.prisma.fiscalYear.findFirst({ where: { id: fiscalYearId, company_id: companyId } });
    if (!fy) throw new NotFoundException('Exercice fiscal introuvable');
    if (fy.is_closed) throw new ForbiddenException('Cet exercice est clôturé : la balance ne peut pas y être importée.');

    const company = await this.prisma.company.findUnique({ where: { id: companyId }, select: { accounting_system: true } });
    if (!company) throw new NotFoundException('Entreprise introuvable');
    const system = company.accounting_system as PlanSystem;

    // ── 1. Lecture du fichier ──────────────────────────────
    let parsed: ReturnType<typeof parseTrialBalance>;
    try {
      parsed = parseTrialBalance(buffer);
    } catch (e: any) {
      throw new BadRequestException(e.message);
    }
    const warnings = [...parsed.warnings];

    // ── 2. Date de l'écriture ──────────────────────────────
    const dateStr = opts.date?.slice(0, 10) ?? parsed.detected_end_date ?? isoDay(fy.end_date);
    const date = new Date(`${dateStr}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) throw new BadRequestException(`Date « ${dateStr} » invalide.`);
    if (date < fy.start_date || date > fy.end_date) {
      const origin = opts.date ? 'La date choisie' : parsed.detected_end_date ? 'La balance (arrêtée au ' + frDay(date) + ')' : 'La date';
      throw new BadRequestException(
        `${origin} n'est pas dans l'exercice « ${fy.label} » (du ${frDay(fy.start_date)} au ${frDay(fy.end_date)}). ` +
        `Choisissez l'exercice qui couvre cette date (créez-le au besoin) ou indiquez une autre date.`,
      );
    }
    const reference = `${BALANCE_IMPORT_REF}${dateStr}`;

    // ── 3. Comptes ─────────────────────────────────────────
    const accounts = await this.prisma.account.findMany({
      where: {
        is_active: true,
        OR: [{ company_id: companyId }, { company_id: null, system }],
      },
      select: { id: true, code: true, label: true, type: true },
    });
    // Numéro en double (ancien libellé conservé + compte officiel) : le compte officiel l'emporte
    accounts.sort((a, b) => Number(b.label.includes('(ancien libellé')) - Number(a.label.includes('(ancien libellé')));
    const byCode = new Map(accounts.map((a) => [a.code.trim(), a]));
    const parentOf = (code: string) => {
      for (let len = code.length - 1; len >= 2; len--) {
        const p = byCode.get(code.slice(0, len));
        if (p) return p;
      }
      return undefined;
    };

    const created_accounts: TrialBalanceImportReport['created_accounts'] = [];
    const toCreate: { code: string; label: string; type: any; parent_code: string }[] = [];
    const unrecognized: TrialBalanceImportReport['unrecognized'] = [];
    const lines: { code: string; label: string; debit: number; credit: number }[] = [];

    for (const l of parsed.lines) {
      const solde = round2(l.debit - l.credit);
      if (!ALLOWED_CLASSES[system].includes(l.code[0]) || l.code[0] === '9') {
        if (Math.abs(solde) >= 0.005) warnings.push(`Compte ${l.code} « ${l.label} » ignoré : la classe ${l.code[0]} n'entre pas dans les états financiers.`);
        continue;
      }
      if (Math.abs(solde) < 0.005) continue;          // compte soldé : aucune ligne
      if (!byCode.has(l.code)) {
        const parent = parentOf(l.code);
        if (!parent) {
          unrecognized.push({ code: l.code, label: l.label, debit: round2(l.debit), credit: round2(l.credit), solde });
          continue;
        }
        const label = (l.label || parent.label).slice(0, 255);
        toCreate.push({ code: l.code, label, type: parent.type, parent_code: parent.code });
        created_accounts.push({ code: l.code, label, parent_code: parent.code });
      }
      lines.push({
        code: l.code,
        label: l.label,
        debit:  solde > 0 ? solde : 0,
        credit: solde < 0 ? -solde : 0,
      });
    }

    const total_debit  = round2(lines.reduce((s, l) => s + l.debit, 0));
    const total_credit = round2(lines.reduce((s, l) => s + l.credit, 0));
    const ecart = round2(total_debit - total_credit);

    // ── 4. Écritures déjà présentes ────────────────────────
    const previous = await this.prisma.journalEntry.findFirst({
      where: { company_id: companyId, fiscal_year_id: fy.id, reference: { startsWith: BALANCE_IMPORT_REF } },
      select: { id: true, entry_date: true },
    });
    const other_entries = await this.prisma.journalEntry.count({
      where: {
        company_id: companyId, fiscal_year_id: fy.id, status: 'validee',
        entry_date: { lte: date },
        OR: [{ reference: null }, { NOT: { reference: { startsWith: BALANCE_IMPORT_REF } } }],
      },
    });
    if (other_entries > 0) {
      warnings.push(
        `L'exercice contient déjà ${other_entries} écriture(s) validée(s) jusqu'au ${frDay(date)} : ` +
        `la balance reprend tous les mouvements, ces écritures seraient comptées deux fois dans les états.`,
      );
    }

    const report: TrialBalanceImportReport = {
      imported: false,
      dry_run: !!opts.dry_run,
      reason: null,
      fiscal_year_id: fy.id,
      entry_id: null,
      reference,
      date: dateStr,
      accounts_read: parsed.lines.length,
      lines: lines.length,
      total_debit, total_credit, ecart,
      resultat: netResult(lines.map((l) => ({ ...l }))),
      amount_columns: parsed.amount_columns,
      created_accounts,
      unrecognized,
      replaced: previous ? { entry_id: previous.id, date: isoDay(previous.entry_date) } : null,
      other_entries,
      warnings,
    };

    if (unrecognized.length) {
      report.reason = `${unrecognized.length} compte(s) ne correspondent à aucun compte du plan : ` +
        `créez-les dans le plan comptable (ou corrigez leur numéro dans le fichier), puis relancez l'import.`;
      return report;
    }
    if (Math.abs(ecart) > 0.01) {
      report.reason = `La balance n'est pas équilibrée : soldes débiteurs ${total_debit} ≠ soldes créditeurs ${total_credit} (écart ${ecart}).`;
      return report;
    }
    if (lines.length < 2) {
      report.reason = 'La balance ne contient aucun compte à solde non nul.';
      return report;
    }
    if (opts.dry_run) return report;

    // ── 5. Enregistrement ──────────────────────────────────
    await this.limits.assertCanCreateEntries(companyId, 1);

    const entryId = await this.prisma.$transaction(async (tx) => {
      if (previous) {
        await tx.journalLine.deleteMany({ where: { entry_id: previous.id } });
        await tx.journalEntry.delete({ where: { id: previous.id } });
      }
      if (toCreate.length) {
        await tx.account.createMany({
          data: toCreate.map((a) => ({
            company_id: companyId, code: a.code, label: a.label, type: a.type,
            system, parent_code: a.parent_code, is_detail: true,
          })),
          skipDuplicates: true,
        });
        const createdRows = await tx.account.findMany({
          where: { company_id: companyId, system, code: { in: toCreate.map((a) => a.code) } },
          select: { id: true, code: true, label: true, type: true },
        });
        for (const a of createdRows) byCode.set(a.code, a);
      }

      const entry = await tx.journalEntry.create({
        data: {
          company_id:     companyId,
          fiscal_year_id: fy.id,
          journal_type:   'od',
          entry_date:     date,
          libelle:        `Balance des comptes au ${frDay(date)}${opts.filename ? ` (${opts.filename})` : ''}`.slice(0, 255),
          reference,
          total_debit,
          total_credit,
          status:         'validee',
          created_by:     userId,
          validated_by:   userId,
          validated_at:   new Date(),
        },
      });
      await tx.journalLine.createMany({
        data: lines.map((l, idx) => ({
          entry_id:   entry.id,
          company_id: companyId,
          account_id: byCode.get(l.code)!.id,
          libelle:    l.label ? l.label.slice(0, 255) : null,
          debit:      l.debit,
          credit:     l.credit,
          line_order: idx + 1,
        })),
      });
      return entry.id;
    }, { timeout: 60_000 });

    this.logger.log(
      `Balance importée : ${lines.length} comptes (${created_accounts.length} créés) dans l'exercice ${fy.id}` +
      `${previous ? ', remplace la balance précédente' : ''}`,
    );
    return { ...report, imported: true, entry_id: entryId };
  }
}
