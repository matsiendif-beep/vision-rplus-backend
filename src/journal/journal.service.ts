import {
  Injectable, NotFoundException,
  ForbiddenException, BadRequestException, Logger,
} from '@nestjs/common';
import { PrismaService }    from '../prisma/prisma.service';
import { AccountingEngine, PeriodAccountTotals } from './accounting.engine';
import { balanceSheetFrom, incomeStatementFrom } from './statement-builders';
import { buildSyscohadaBalanceSheet, buildSyscohadaIncomeStatement } from './syscohada-statements';
import { buildSyscohadaCashFlow } from './syscohada-cashflow';
import { PlanSystem } from '../accounting-plans';
import { PlanLimitsService } from '../common/plan/plan-limits.service';
import {
  CreateJournalEntryDto,
  UpdateJournalEntryDto,
  FilterEntriesDto,
  ReverseEntryDto,
  StatementPeriodQueryDto,
} from './dto/journal.dto';

// ── Périodes des états financiers ─────────────────────────────
interface Period { fiscal_year_id: string; fiscal_year_label: string; start: Date; end: Date }
interface ResolvedPeriods { n: Period; n1: Period | null; n1_reason: string | null }

const describePeriod = (p: Period) => ({
  fiscal_year_id:    p.fiscal_year_id,
  fiscal_year_label: p.fiscal_year_label,
  start_date:        p.start.toISOString().slice(0, 10),
  end_date:          p.end.toISOString().slice(0, 10),
});

/** Même date un an plus tôt (29 février → 28 février). */
function minusOneYear(d: Date): Date {
  const y = d.getUTCFullYear() - 1, m = d.getUTCMonth();
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay)));
}

@Injectable()
export class JournalService {
  private readonly logger = new Logger(JournalService.name);

  constructor(
    private prisma:  PrismaService,
    private engine:  AccountingEngine,
    private limits:  PlanLimitsService,
  ) {}

  /** Plan comptable de l'entreprise : seuls ses comptes système sont utilisables
   *  (évite qu'une entreprise OHADA reçoive un compte PCG de même numéro). */
  private async companySystem(companyId: string) {
    const c = await this.prisma.company.findUnique({ where: { id: companyId }, select: { accounting_system: true } });
    if (!c) throw new NotFoundException('Entreprise introuvable');
    return c.accounting_system;
  }

  // ══════════════════════════════════════════════════════════
  //  CRÉER UNE ÉCRITURE
  // ══════════════════════════════════════════════════════════
  async createEntry(
    companyId  : string,
    userId     : string,
    dto        : CreateJournalEntryDto,
  ) {
    // 1. Vérifier que l'exercice existe et n'est pas clôturé
    const fiscalYear = await this.prisma.fiscalYear.findFirst({
      where: { id: dto.fiscal_year_id, company_id: companyId },
    });
    if (!fiscalYear)       throw new NotFoundException('Exercice fiscal introuvable');
    if (fiscalYear.is_closed) {
      throw new ForbiddenException(
        'Cet exercice est clôturé. Aucune écriture ne peut y être ajoutée.',
      );
    }
    // Plan Gratuit : 10 écritures par mois
    await this.limits.assertCanCreateEntries(companyId, 1);

    // 2. Vérifier que la date est dans l'exercice
    const entryDate = new Date(dto.entry_date);
    if (entryDate < fiscalYear.start_date || entryDate > fiscalYear.end_date) {
      throw new BadRequestException(
        `La date doit être dans l'exercice : ${fiscalYear.start_date.toISOString().slice(0,10)} → ${fiscalYear.end_date.toISOString().slice(0,10)}`,
      );
    }

    // 3. Filtrer les lignes valides pour le brouillon :
    //    - account_id présent (lignes vides ignorées silencieusement)
    //    - au moins un montant non nul
    //    - compte actif dans cette entreprise ou plan système
    const rawLines = dto.lines.filter((l) => l.account_id && (l.debit > 0 || l.credit > 0));
    let validLines = rawLines;
    const lineWarnings: string[] = [];
    if (rawLines.length > 0) {
      const uniqueIds = [...new Set(rawLines.map((l) => l.account_id!))];
      const accounts  = await this.prisma.account.findMany({
        where: {
          id:        { in: uniqueIds },
          is_active: true,
          OR: [
            { company_id: companyId },
            { company_id: null, system: await this.companySystem(companyId) },
          ],
        },
      });
      const validIds = new Set(accounts.map((a) => a.id));
      validLines = rawLines.filter((l) => {
        if (validIds.has(l.account_id!)) return true;
        lineWarnings.push(`Compte introuvable ou inactif — ligne ignorée (id: ${l.account_id})`);
        return false;
      });
    }

    const totalDebit  = validLines.reduce((s, l) => s + l.debit,  0);
    const totalCredit = validLines.reduce((s, l) => s + l.credit, 0);

    // 5. Insertion atomique (en-tête + lignes)
    const entry = await this.prisma.$transaction(async (tx) => {
      const newEntry = await tx.journalEntry.create({
        data: {
          company_id:     companyId,
          fiscal_year_id: dto.fiscal_year_id,
          journal_type:   dto.journal_type,
          entry_date:     new Date(dto.entry_date),
          libelle:        dto.libelle,
          reference:      dto.reference,
          total_debit:    totalDebit,
          total_credit:   totalCredit,
          status:         'brouillon',
          created_by:     userId,
        },
      });

      if (validLines.length > 0) {
        await tx.journalLine.createMany({
          data: validLines.map((line, index) => ({
            entry_id:   newEntry.id,
            company_id: companyId,
            account_id: line.account_id!,
            libelle:    line.libelle,
            debit:      line.debit,
            credit:     line.credit,
            line_order: index + 1,
          })),
        });
      }

      return newEntry;
    });

    this.logger.log(`Écriture créée : ${entry.id} | ${entry.libelle} | ${totalDebit}€`);
    const created = await this.findOneEntry(entry.id, companyId);
    return lineWarnings.length > 0 ? { ...created, warnings: lineWarnings } : created;
  }

  // ══════════════════════════════════════════════════════════
  //  LISTE DES ÉCRITURES (paginée + filtrée)
  // ══════════════════════════════════════════════════════════
  async findAllEntries(companyId: string, filters: FilterEntriesDto) {
    const page  = filters.page  ?? 1;
    const limit = filters.limit ?? 30;
    const skip  = (page - 1) * limit;

    const where: any = { company_id: companyId };

    if (filters.journal_type)    where.journal_type   = filters.journal_type;
    if (filters.status)          where.status         = filters.status;
    if (filters.fiscal_year_id)  where.fiscal_year_id = filters.fiscal_year_id;
    if (filters.date_from || filters.date_to) {
      where.entry_date = {};
      if (filters.date_from) where.entry_date.gte = new Date(filters.date_from);
      if (filters.date_to)   where.entry_date.lte = new Date(filters.date_to);
    }
    if (filters.search) {
      where.OR = [
        { libelle:   { contains: filters.search, mode: 'insensitive' } },
        { reference: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const [entries, total] = await Promise.all([
      this.prisma.journalEntry.findMany({
        where,
        include: {
          lines: {
            include: {
              account: { select: { code: true, label: true, type: true } },
            },
            orderBy: { line_order: 'asc' },
          },
          creator:    { select: { first_name: true, last_name: true } },
          validator:  { select: { first_name: true, last_name: true } },
        },
        orderBy: [{ entry_date: 'desc' }, { created_at: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.journalEntry.count({ where }),
    ]);

    return {
      data:       entries,
      pagination: {
        total,
        page,
        limit,
        total_pages: Math.ceil(total / limit),
      },
    };
  }

  // ══════════════════════════════════════════════════════════
  //  RÉCUPÉRER UNE ÉCRITURE
  // ══════════════════════════════════════════════════════════
  async findOneEntry(entryId: string, companyId: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, company_id: companyId },
      include: {
        lines: {
          include: {
            account: {
              select: { code: true, label: true, type: true, system: true },
            },
          },
          orderBy: { line_order: 'asc' },
        },
        fiscal_year: { select: { label: true, start_date: true, end_date: true } },
        creator:     { select: { first_name: true, last_name: true, email: true } },
        validator:   { select: { first_name: true, last_name: true } },
      },
    });

    if (!entry) throw new NotFoundException('Écriture introuvable');
    return entry;
  }

  // ══════════════════════════════════════════════════════════
  //  MODIFIER UNE ÉCRITURE (brouillon uniquement)
  // ══════════════════════════════════════════════════════════
  async updateEntry(
    entryId    : string,
    companyId  : string,
    userId     : string,
    dto        : UpdateJournalEntryDto,
  ) {
    const existing = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, company_id: companyId },
    });
    if (!existing) throw new NotFoundException('Écriture introuvable');

    if (existing.status === 'validee') {
      throw new ForbiddenException(
        'Une écriture validée ne peut plus être modifiée. ' +
        'Utilisez une écriture de contrepassation.',
      );
    }
    if (existing.status === 'annulee') {
      throw new ForbiddenException('Une écriture annulée ne peut pas être modifiée');
    }

    // Filtrer les lignes valides (brouillon : pas de validation de l'équilibre)
    let filteredLines: typeof dto.lines | undefined;
    let totalDebit  = Number(existing.total_debit);
    let totalCredit = Number(existing.total_credit);

    if (dto.lines) {
      const rawLines = dto.lines.filter((l) => l.account_id && (l.debit > 0 || l.credit > 0));
      if (rawLines.length > 0) {
        const uniqueIds = [...new Set(rawLines.map((l) => l.account_id!))];
        const accounts  = await this.prisma.account.findMany({
          where: {
            id:        { in: uniqueIds },
            is_active: true,
            OR: [
              { company_id: companyId },
              { company_id: null, system: await this.companySystem(companyId) },
            ],
          },
        });
        const validIds  = new Set(accounts.map((a) => a.id));
        filteredLines   = rawLines.filter((l) => validIds.has(l.account_id!));
      } else {
        filteredLines = [];
      }
      totalDebit  = filteredLines.reduce((s, l) => s + l.debit,  0);
      totalCredit = filteredLines.reduce((s, l) => s + l.credit, 0);
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        // Mettre à jour l'en-tête
        await tx.journalEntry.update({
          where: { id: entryId },
          data: {
            ...(dto.journal_type !== undefined && { journal_type: dto.journal_type }),
            ...(dto.entry_date   !== undefined && { entry_date:   new Date(dto.entry_date) }),
            ...(dto.libelle      !== undefined && { libelle:      dto.libelle }),
            ...(dto.reference    !== undefined && { reference:    dto.reference }),
            total_debit:  totalDebit,
            total_credit: totalCredit,
          },
        });

        // Si nouvelles lignes : supprimer les anciennes et recréer
        if (filteredLines !== undefined) {
          await tx.journalLine.deleteMany({ where: { entry_id: entryId } });
          if (filteredLines.length > 0) {
            await tx.journalLine.createMany({
              data: filteredLines.map((line, index) => ({
                entry_id:   entryId,
                company_id: companyId,
                account_id: line.account_id!,
                libelle:    line.libelle ?? null,
                debit:      line.debit,
                credit:     line.credit,
                line_order: index + 1,
              })),
            });
          }
        }
      });
    } catch (err: any) {
      this.logger.error(`updateEntry error: ${err?.message ?? err}`, err?.stack);
      if (err?.code === 'P2025') throw new NotFoundException('Écriture introuvable lors de la mise à jour');
      if (err?.code === 'P2003') throw new BadRequestException('Compte introuvable — vérifiez le plan de comptes');
      if (err?.code === 'P2034') throw new BadRequestException('Mise à jour échouée (timeout) — réessayez');
      throw new BadRequestException(`Erreur lors de la mise à jour : ${err?.message ?? 'inconnue'}`);
    }

    // findOneEntry en dehors de la transaction pour lire l'état committé
    return this.findOneEntry(entryId, companyId);
  }

  // ══════════════════════════════════════════════════════════
  //  SUPPRIMER UNE ÉCRITURE (brouillon uniquement)
  // ══════════════════════════════════════════════════════════
  async deleteEntry(entryId: string, companyId: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, company_id: companyId },
    });
    if (!entry) throw new NotFoundException('Écriture introuvable');
    if (entry.status !== 'brouillon') {
      throw new ForbiddenException(
        'Seules les écritures en brouillon peuvent être supprimées. ' +
        'Pour annuler une écriture validée, utilisez la contrepassation.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.journalLine.deleteMany({ where: { entry_id: entryId } });
      await tx.journalEntry.delete({ where: { id: entryId } });
    });

    this.logger.log(`Écriture supprimée : ${entryId}`);
    return { message: 'Écriture supprimée' };
  }

  // ══════════════════════════════════════════════════════════
  //  VALIDER UNE ÉCRITURE (brouillon → validée)
  // ══════════════════════════════════════════════════════════
  async validateEntry(entryId: string, companyId: string, userId: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where:   { id: entryId, company_id: companyId },
      include: { lines: true },
    });
    if (!entry) throw new NotFoundException('Écriture introuvable');
    if (entry.status === 'validee') {
      throw new BadRequestException('Cette écriture est déjà validée');
    }
    if (entry.status === 'annulee') {
      throw new ForbiddenException('Impossible de valider une écriture annulée');
    }

    // Vérifications strictes avant validation définitive
    if (entry.lines.length < 2) {
      throw new BadRequestException(
        "L'écriture doit comporter au moins 2 lignes pour être validée",
      );
    }

    const accountIds = [...new Set(entry.lines.map((l) => l.account_id))];
    const accounts   = await this.prisma.account.findMany({
      where: {
        id:        { in: accountIds },
        is_active: true,
        OR: [
          { company_id: companyId },
          { company_id: null, system: await this.companySystem(companyId) },
        ],
      },
    });
    if (accounts.length !== accountIds.length) {
      throw new BadRequestException(
        "Un ou plusieurs comptes sont introuvables ou inactifs. Modifiez l'écriture avant de valider.",
      );
    }

    // Vérification de l'équilibre débit = crédit
    try {
      this.engine.validateEntry(
        entry.lines.map((l) => ({
          debit:  Number(l.debit),
          credit: Number(l.credit),
        })),
      );
    } catch (err) {
      throw new BadRequestException(`Validation impossible : ${err.message}`);
    }

    const validated = await this.prisma.journalEntry.update({
      where: { id: entryId },
      data:  {
        status:       'validee',
        validated_by: userId,
        validated_at: new Date(),
      },
    });

    this.logger.log(`Écriture validée : ${entryId} par user ${userId}`);
    return validated;
  }

  // ══════════════════════════════════════════════════════════
  //  CONTREPASSATION (annuler une écriture validée)
  //  Crée une écriture miroir avec débit/crédit inversés
  // ══════════════════════════════════════════════════════════
  async reverseEntry(
    entryId    : string,
    companyId  : string,
    userId     : string,
    dto        : ReverseEntryDto,
  ) {
    const original = await this.prisma.journalEntry.findFirst({
      where:   { id: entryId, company_id: companyId },
      include: { lines: true },
    });
    if (!original) throw new NotFoundException('Écriture introuvable');

    if (original.status !== 'validee') {
      throw new ForbiddenException(
        'Seule une écriture validée peut être contrepassée',
      );
    }

    const libelle = dto.libelle ?? `Contrepassation : ${original.libelle}`;

    // Inverser débit ↔ crédit sur chaque ligne
    const reversedLines = original.lines.map((line) => ({
      account_id: line.account_id,
      libelle:    line.libelle ?? undefined,
      debit:      Number(line.credit),  // Crédit devient débit
      credit:     Number(line.debit),   // Débit devient crédit
    }));

    return this.prisma.$transaction(async (tx) => {
      // Créer l'écriture de contrepassation
      const reversal = await tx.journalEntry.create({
        data: {
          company_id:     companyId,
          fiscal_year_id: original.fiscal_year_id,
          journal_type:   original.journal_type,
          entry_date:     new Date(dto.reversal_date),
          libelle,
          reference:      `CONTREPASS-${original.reference ?? original.id.slice(0, 8)}`,
          total_debit:    Number(original.total_credit),
          total_credit:   Number(original.total_debit),
          status:         'brouillon',
          created_by:     userId,
        },
      });

      await tx.journalLine.createMany({
        data: reversedLines.map((line, index) => ({
          entry_id:   reversal.id,
          company_id: companyId,
          account_id: line.account_id,
          libelle:    line.libelle,
          debit:      line.debit,
          credit:     line.credit,
          line_order: index + 1,
        })),
      });

      // Marquer l'originale comme annulée
      await tx.journalEntry.update({
        where: { id: entryId },
        data:  { status: 'annulee' },
      });

      this.logger.log(`Contrepassation créée : ${reversal.id} ← ${entryId}`);
      return { original_entry: entryId, reversal_entry: reversal.id, libelle };
    });
  }

  // ══════════════════════════════════════════════════════════
  //  ÉTATS FINANCIERS (délégués au moteur comptable)
  //  Période N (dates libres dans l'exercice) et colonne N-1.
  //  Pour une entreprise SYSCOHADA, l'état par postes de la liasse
  //  (champ `syscohada`) porte les deux colonnes.
  // ══════════════════════════════════════════════════════════

  async getIncomeStatement(companyId: string, fiscalYearId: string, q: StatementPeriodQueryDto = {}) {
    const periods = await this.resolvePeriods(companyId, fiscalYearId, q, false);
    return this.buildStatement(companyId, periods, 'income');
  }

  async getBalanceSheet(companyId: string, fiscalYearId: string, q: StatementPeriodQueryDto = {}) {
    // Le bilan est un cumul depuis le début de l'exercice jusqu'à la date d'arrêté
    const periods = await this.resolvePeriods(companyId, fiscalYearId, q, true);
    return this.buildStatement(companyId, periods, 'balance');
  }

  private async buildStatement(companyId: string, periods: ResolvedPeriods, kind: 'income' | 'balance') {
    const { n, n1 } = periods;
    const [rowsN, rowsN1, system] = await Promise.all([
      this.engine.getPeriodTotals(companyId, n.fiscal_year_id, n),
      n1 ? this.engine.getPeriodTotals(companyId, n1.fiscal_year_id, n1) : Promise.resolve(null),
      this.companySystem(companyId),
    ]);
    const sys = system as PlanSystem;
    const build = (rows: PeriodAccountTotals[]) =>
      kind === 'income' ? incomeStatementFrom(rows, sys) : balanceSheetFrom(rows, sys);

    const out: any = {
      ...build(rowsN),
      period:   describePeriod(n),
      previous: rowsN1 && n1 ? { ...build(rowsN1), period: describePeriod(n1) } : null,
      previous_unavailable_reason: periods.n1_reason,
      system: sys,
    };
    if (sys === 'ohada') {
      out.syscohada = kind === 'income'
        ? buildSyscohadaIncomeStatement(rowsN, rowsN1)
        : buildSyscohadaBalanceSheet(rowsN, rowsN1);
      // Tableau des flux de trésorerie : nécessite les soldes N-1
      if (kind === 'balance' && rowsN1) out.syscohada_cashflow = buildSyscohadaCashFlow(rowsN, rowsN1, out.syscohada);
    }
    return out;
  }

  /** Périodes N et N-1 d'un état, contrôlées par rapport aux exercices. */
  private async resolvePeriods(
    companyId: string, fiscalYearId: string, q: StatementPeriodQueryDto, cumulative: boolean,
  ): Promise<ResolvedPeriods> {
    const fy = await this.checkFiscalYearAccess(companyId, fiscalYearId);
    const day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);
    const fr  = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

    const end   = q.end_date ? day(q.end_date) : fy.end_date;
    const start = cumulative || !q.start_date ? fy.start_date : day(q.start_date);
    if (start > end) throw new BadRequestException('La date de début doit précéder la date de fin.');
    if (start < fy.start_date || end > fy.end_date) {
      throw new BadRequestException(
        `La période doit être comprise dans l'exercice « ${fy.label} » (du ${fr(fy.start_date)} au ${fr(fy.end_date)}).`,
      );
    }
    const n: Period = { fiscal_year_id: fy.id, fiscal_year_label: fy.label, start, end };

    if (q.compare === false) return { n, n1: null, n1_reason: null };

    // N-1 : dates données, sinon les mêmes dates un an plus tôt
    const end1 = q.compare_end_date ? day(q.compare_end_date) : minusOneYear(end);
    const fy1 = await this.prisma.fiscalYear.findFirst({
      where: { company_id: companyId, start_date: { lte: end1 }, end_date: { gte: end1 } },
      orderBy: { start_date: 'desc' },
    });
    if (!fy1) {
      return { n, n1: null, n1_reason: `Aucun exercice ne couvre le ${fr(end1)} : colonne N-1 non disponible.` };
    }
    let start1 = cumulative ? fy1.start_date
      : q.compare_start_date ? day(q.compare_start_date)
      : minusOneYear(start);
    if (start1 < fy1.start_date) start1 = fy1.start_date;
    if (start1 > end1) throw new BadRequestException('La période N-1 : la date de début doit précéder la date de fin.');
    return { n, n1: { fiscal_year_id: fy1.id, fiscal_year_label: fy1.label, start: start1, end: end1 }, n1_reason: null };
  }

  async getDashboard(companyId: string, fiscalYearId: string) {
    await this.checkFiscalYearAccess(companyId, fiscalYearId);

    const [cashBalance, incomeStatement, monthlyEvolution, draftEntries] =
      await Promise.all([
        this.engine.getCashBalance(companyId, fiscalYearId),
        this.engine.getIncomeStatement(companyId, fiscalYearId),
        this.engine.getMonthlyEvolution(companyId, fiscalYearId),
        this.prisma.journalEntry.count({
          where: { company_id: companyId, fiscal_year_id: fiscalYearId, status: 'brouillon' },
        }),
      ]);

    return {
      cash_balance:     cashBalance,
      total_produits:   incomeStatement.total_produits,
      total_charges:    incomeStatement.total_charges,
      resultat_net:     incomeStatement.resultat_net,
      nature_resultat:  incomeStatement.nature_resultat,
      monthly_evolution: monthlyEvolution,
      pending_entries:  draftEntries,
      generated_at:     new Date().toISOString(),
    };
  }

  // ══════════════════════════════════════════════════════════
  //  EXPORT CSV
  //  Retourne le contenu CSV de toutes les écritures (avec leurs lignes)
  // ══════════════════════════════════════════════════════════
  async exportCsv(companyId: string, fiscalYearId?: string): Promise<string> {
    const entries = await this.prisma.journalEntry.findMany({
      where: {
        company_id:     companyId,
        ...(fiscalYearId && { fiscal_year_id: fiscalYearId }),
      },
      include: {
        lines: {
          include: { account: { select: { code: true, label: true } } },
          orderBy: { line_order: 'asc' },
        },
      },
      orderBy: { entry_date: 'asc' },
    });

    const header = 'date,piece,compte,libelle_compte,tiers,libelle,debit,credit,journal_type,statut';
    const rows: string[] = [header];

    for (const entry of entries) {
      for (const line of entry.lines) {
        const cols = [
          entry.entry_date.toISOString().slice(0, 10),
          entry.reference ?? '',
          line.account?.code ?? '',
          line.account?.label ?? '',
          `"${(line.libelle ?? '').replace(/"/g, '""')}"`,
          `"${entry.libelle.replace(/"/g, '""')}"`,
          line.debit.toString(),
          line.credit.toString(),
          entry.journal_type,
          entry.status,
        ];
        rows.push(cols.join(','));
      }
    }

    return rows.join('\r\n');
  }

  // ══════════════════════════════════════════════════════════
  //  IMPORT CSV
  //  Format attendu : date,piece,compte,tiers,libelle,debit,credit,journal_type
  //  Les lignes sont groupées par (piece + date + libelle) en une seule écriture
  // ══════════════════════════════════════════════════════════
  async importCsv(companyId: string, userId: string, fileBuffer: Buffer) {
    // Encodage : UTF-8 (« CSV UTF-8 ») ou Windows-1252 (« CSV » d'un Excel français)
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(fileBuffer);
    } catch {
      text = new TextDecoder('windows-1252').decode(fileBuffer);
    }
    text = text.replace(/^﻿/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim());

    if (lines.length < 2) throw new BadRequestException('Fichier CSV vide ou invalide');

    // Séparateur : « ; » (Excel français) ou « , » — déduit de la ligne d'en-tête
    const header = lines[0];
    const sep = (header.match(/;/g)?.length ?? 0) > (header.match(/,/g)?.length ?? 0) ? ';' : ',';
    // Montants : accepte « 1 234,56 » (format français) et « 1234.56 »
    const parseAmount = (s: string | undefined) => {
      if (!s) return 0;
      const n = parseFloat(s.replace(/[\s  ]/g, '').replace(',', '.'));
      return Number.isFinite(n) ? n : 0;
    };
    // Dates : accepte AAAA-MM-JJ et JJ/MM/AAAA (format français)
    const normalizeDate = (s: string) => {
      const fr = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
      return fr ? `${fr[3]}-${fr[2].padStart(2, '0')}-${fr[1].padStart(2, '0')}` : s;
    };

    // Exercices ouverts : chaque pièce va dans celui qui contient sa date
    // (une balance 2025 et une balance 2026 s'importent sans changer d'exercice)
    const openYears = await this.prisma.fiscalYear.findMany({
      where: { company_id: companyId, is_closed: false },
      orderBy: { start_date: 'desc' },
    });
    if (!openYears.length) throw new BadRequestException('Aucun exercice fiscal ouvert trouvé');
    const yearOf = (d: Date) => openYears.find((fy) => d >= fy.start_date && d <= fy.end_date);

    // Charger tous les comptes de l'entreprise (y compris système)
    const system = await this.companySystem(companyId);
    const accounts = await this.prisma.account.findMany({
      where: {
        is_active: true,
        OR: [{ company_id: companyId }, { company_id: null, system }],
      },
      select: { id: true, code: true, label: true, type: true },
    });
    // Si un numéro existe en double (ancien libellé conservé + compte officiel),
    // l'import utilise le compte officiel : les anciens passent en premier et sont écrasés.
    accounts.sort((a, b) => Number(b.label.includes('(ancien libellé')) - Number(a.label.includes('(ancien libellé')));
    const accountByCode = new Map(accounts.map((a) => [a.code.trim(), a.id]));
    const accountMeta   = new Map(accounts.map((a) => [a.code.trim(), a]));

    // Compte absent du plan : il est créé comme sous-compte du compte parent le plus proche
    // ('52110001' sous '5211'). Le verser dans le parent compenserait les soldes de sens
    // contraires (une banque débitrice et une banque créditrice) et fausserait le bilan.
    const newAccounts = new Map<string, { code: string; label: string; type: any; parent_code: string }>();
    const resolveAccount = (code: string, label?: string): string | undefined => {
      const trimmed = code.trim();
      if (accountByCode.has(trimmed)) return accountByCode.get(trimmed);
      if (newAccounts.has(trimmed)) return `new:${trimmed}`;
      if (!/^\d[\dA-Za-z]*$/.test(trimmed)) return undefined;
      for (let len = trimmed.length - 1; len >= 2; len--) {
        const parent = accountMeta.get(trimmed.slice(0, len));
        if (!parent) continue;
        // Libellé : celui de la ligne, sans le préfixe « Balance du … au … - » d'un export de balance
        const own = (label ?? '').replace(/^Balance du .*? au \d{1,2}\/\d{1,2}\/\d{2,4}\s*-\s*/i, '').trim();
        newAccounts.set(trimmed, { code: trimmed, label: (own || parent.label).slice(0, 255), type: parent.type, parent_code: parent.code });
        return `new:${trimmed}`;
      }
      return undefined;
    };

    // Parser le CSV (ignorer la première ligne = en-têtes)
    type CsvRow = { date: string; piece: string; compte: string; tiers: string; libelle: string; debit: number; credit: number; journal_type: string };
    const rows: CsvRow[] = [];
    const errors: string[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
      if (cols.length < 7) continue;
      const [rawDate, piece, compte, tiers, libelle, debitStr, creditStr, journal_type] = cols;
      if (!rawDate || !piece || !compte) continue;
      const date = normalizeDate(rawDate);
      if (Number.isNaN(new Date(date).getTime())) {
        errors.push(`Ligne ${i + 1}: date "${rawDate}" invalide (formats acceptés : 2026-03-15 ou 15/03/2026)`);
        continue;
      }

      const accountId = resolveAccount(compte, tiers || libelle);
      if (!accountId) {
        errors.push(`Ligne ${i + 1}: compte "${compte}" introuvable (ni exact ni par préfixe)`);
        continue;
      }

      rows.push({
        date, piece, compte, tiers, libelle,
        debit:  parseAmount(debitStr),
        credit: parseAmount(creditStr),
        // Type de journal insensible à la casse ; inconnu ou absent → OD
        journal_type: ['achats', 'ventes', 'banque', 'caisse', 'od', 'salaires', 'actif']
          .includes((journal_type ?? '').toLowerCase()) ? journal_type.toLowerCase() : 'od',
      });
    }

    // Grouper par (piece + date) si pièce renseignée, sinon (date + libelle)
    // → fusionne les lignes débit/crédit même si leurs libellés diffèrent
    const grouped = new Map<string, CsvRow[]>();
    for (const row of rows) {
      const piece = row.piece?.trim();
      const key   = piece
        ? `REF:${piece}|${row.date}`
        : `AUTO:${row.date}|${row.libelle}`;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(row);
    }

    // Pré-valider tous les groupes avant d'écrire en base
    type ValidGroup = { first: CsvRow; groupRows: CsvRow[]; totalDebit: number; totalCredit: number; entryDate: Date; fiscalYearId: string };
    const validGroups: ValidGroup[] = [];
    let skipped = 0;

    for (const [, groupRows] of grouped) {
      const first     = groupRows[0];
      const entryDate = new Date(first.date);

      const fiscalYear = yearOf(entryDate);
      if (!fiscalYear) {
        skipped++;
        errors.push(`Pièce "${first.piece || first.libelle}" du ${first.date} — aucun exercice ouvert ne couvre cette date (créez-le dans « Mes entreprises »), ignorée`);
        continue;
      }

      const totalDebit  = groupRows.reduce((s, r) => s + r.debit,  0);
      const totalCredit = groupRows.reduce((s, r) => s + r.credit, 0);

      if (groupRows.length < 2) {
        skipped++;
        errors.push(`Pièce "${first.piece || first.libelle}" du ${first.date} — une seule ligne comptable, ignorée (vérifiez les codes comptes)`);
        continue;
      }

      if (Math.abs(totalDebit - totalCredit) > 0.01) {
        skipped++;
        errors.push(`Pièce "${first.piece || first.libelle}" du ${first.date} — déséquilibrée (débit ${totalDebit.toFixed(2)} ≠ crédit ${totalCredit.toFixed(2)}), ignorée`);
        continue;
      }

      validGroups.push({ first, groupRows, totalDebit, totalCredit, entryDate, fiscalYearId: fiscalYear.id });
    }

    // Plan Gratuit : l'import est refusé en entier s'il dépasse le quota du mois
    // (pas d'import partiel, pour ne pas laisser un journal incomplet).
    if (validGroups.length > 0) {
      await this.limits.assertCanCreateEntries(companyId, validGroups.length);
    }

    // Créer toutes les écritures valides en UNE SEULE transaction (beaucoup plus rapide)
    let created = 0;
    let createdAccounts = 0;
    if (validGroups.length > 0) {
      await this.prisma.$transaction(
        async (tx) => {
          // Sous-comptes à créer (seulement ceux des pièces retenues)
          const needed = [...newAccounts.values()].filter((a) =>
            validGroups.some((g) => g.groupRows.some((r) => r.compte.trim() === a.code)));
          if (needed.length) {
            await tx.account.createMany({
              data: needed.map((a) => ({
                company_id: companyId, code: a.code, label: a.label, type: a.type,
                system, parent_code: a.parent_code, is_detail: true,
              })),
              skipDuplicates: true,
            });
            const rows = await tx.account.findMany({
              where: { company_id: companyId, system, code: { in: needed.map((a) => a.code) } },
              select: { id: true, code: true },
            });
            for (const a of rows) accountByCode.set(a.code, a.id);
            createdAccounts = needed.length;
          }
          for (const { first, groupRows, totalDebit, totalCredit, entryDate, fiscalYearId } of validGroups) {
            const entry = await tx.journalEntry.create({
              data: {
                company_id:     companyId,
                fiscal_year_id: fiscalYearId,
                journal_type:   first.journal_type as any,
                entry_date:     entryDate,
                libelle:        first.libelle,
                reference:      first.piece || null,
                total_debit:    totalDebit,
                total_credit:   totalCredit,
                status:         'brouillon',
                created_by:     userId,
              },
            });

            await tx.journalLine.createMany({
              data: groupRows.map((r, idx) => ({
                entry_id:   entry.id,
                company_id: companyId,
                account_id: accountByCode.get(r.compte.trim()) ?? resolveAccount(r.compte)!,
                libelle:    r.tiers || r.libelle || null,
                debit:      r.debit,
                credit:     r.credit,
                line_order: idx + 1,
              })),
            });

            created++;
          }
        },
        { timeout: 30_000 }, // 30s max pour les gros fichiers
      );
    }

    this.logger.log(`Import CSV: ${created} écritures créées, ${createdAccounts} comptes créés, ${skipped} ignorées, ${errors.length} erreurs`);
    return { created, skipped, errors, created_accounts: createdAccounts };
  }

  // ══════════════════════════════════════════════════════════
  //  REMISE À ZÉRO TOTALE — supprime TOUTES les écritures (brouillon + validées)
  // ══════════════════════════════════════════════════════════
  async deleteAllEntries(companyId: string): Promise<{ deleted: number }> {
    const entries = await this.prisma.journalEntry.findMany({
      where:  { company_id: companyId },
      select: { id: true },
    });
    const ids = entries.map((e) => e.id);
    if (ids.length === 0) return { deleted: 0 };

    await this.prisma.$transaction(async (tx) => {
      await tx.journalLine.deleteMany({ where: { entry_id: { in: ids } } });
      await tx.journalEntry.deleteMany({ where: { id:       { in: ids } } });
    });

    this.logger.warn(`REMISE À ZÉRO TOTALE : ${ids.length} écriture(s) supprimée(s) pour ${companyId}`);
    return { deleted: ids.length };
  }

  // ══════════════════════════════════════════════════════════
  //  SUPPRESSION TOTALE — supprimer TOUS les brouillons
  // ══════════════════════════════════════════════════════════
  async deleteAllDrafts(companyId: string): Promise<{ deleted: number }> {
    const drafts = await this.prisma.journalEntry.findMany({
      where:  { company_id: companyId, status: 'brouillon' },
      select: { id: true },
    });
    const ids = drafts.map((e) => e.id);
    if (ids.length === 0) return { deleted: 0 };

    await this.prisma.$transaction(async (tx) => {
      await tx.journalLine.deleteMany({ where: { entry_id: { in: ids } } });
      await tx.journalEntry.deleteMany({ where: { id:       { in: ids } } });
    });

    this.logger.log(`Suppression totale : ${ids.length} brouillon(s) supprimé(s) pour ${companyId}`);
    return { deleted: ids.length };
  }

  // ══════════════════════════════════════════════════════════
  //  NETTOYAGE — supprimer les brouillons déséquilibrés
  //  (écritures avec total_debit ≠ total_credit ou < 2 lignes)
  // ══════════════════════════════════════════════════════════
  async deleteUnbalancedDrafts(companyId: string): Promise<{ deleted: number }> {
    // Récupérer tous les brouillons avec leurs lignes
    const drafts = await this.prisma.journalEntry.findMany({
      where:   { company_id: companyId, status: 'brouillon' },
      include: { lines: { select: { id: true } } },
    });

    const unbalancedIds = drafts
      .filter((e) => {
        const lineCount = e.lines.length;
        const diff      = Math.abs(Number(e.total_debit) - Number(e.total_credit));
        return lineCount < 2 || diff > 0.01;
      })
      .map((e) => e.id);

    if (unbalancedIds.length === 0) return { deleted: 0 };

    await this.prisma.$transaction(async (tx) => {
      await tx.journalLine.deleteMany({ where: { entry_id: { in: unbalancedIds } } });
      await tx.journalEntry.deleteMany({ where: { id:       { in: unbalancedIds } } });
    });

    this.logger.log(`Nettoyage : ${unbalancedIds.length} brouillon(s) déséquilibré(s) supprimé(s)`);
    return { deleted: unbalancedIds.length };
  }

  // ── Vérification accès exercice ───────────────────────────
  private async checkFiscalYearAccess(companyId: string, fiscalYearId: string) {
    const fy = await this.prisma.fiscalYear.findFirst({
      where: { id: fiscalYearId, company_id: companyId },
    });
    if (!fy) throw new NotFoundException('Exercice fiscal introuvable');
    return fy;
  }
}
