import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PlanSystem } from '../accounting-plans';
import {
  AccountBalance, AccountNature, BalanceSheet, IncomeStatement, PeriodAccountTotals,
  balanceSheetFrom, incomeStatementFrom,
} from './statement-builders';

export type { AccountBalance, AccountNature, BalanceSheet, IncomeStatement, PeriodAccountTotals };

/** Période d'un état : dates incluses (la date de fin couvre toute la journée). */
export interface StatementPeriod {
  start: Date;
  end  : Date;
}

// ─────────────────────────────────────────────────────────────

@Injectable()
export class AccountingEngine {
  constructor(private prisma: PrismaService) {}

  // ══════════════════════════════════════════════════════════
  //  1. RÈGLE FONDAMENTALE : calcul du solde selon le type
  // ══════════════════════════════════════════════════════════
  computeBalance(
    totalDebit  : number,
    totalCredit : number,
    accountType : string,
  ): { solde: number; nature: AccountNature } {
    const isDebitNormal = ['actif', 'charge', 'tresorerie'].includes(accountType);

    const solde = isDebitNormal
      ? totalDebit - totalCredit   // Actif/Charge : solde débiteur normal
      : totalCredit - totalDebit;  // Passif/Produit : solde créditeur normal

    const nature: AccountNature =
      solde >= 0
        ? isDebitNormal ? 'debiteur' : 'crediteur'
        : isDebitNormal ? 'crediteur' : 'debiteur';

    return { solde: Math.abs(solde), nature };
  }

  // ══════════════════════════════════════════════════════════
  //  2. VALIDATION ÉCRITURE : débit = crédit
  // ══════════════════════════════════════════════════════════
  validateEntry(lines: { debit: number; credit: number }[]): void {
    if (lines.length < 2) {
      throw new Error('Une écriture doit comporter au moins 2 lignes');
    }

    for (const line of lines) {
      if (line.debit > 0 && line.credit > 0) {
        throw new Error('Une ligne ne peut pas avoir débit ET crédit non nuls simultanément');
      }
      if (line.debit === 0 && line.credit === 0) {
        throw new Error('Ligne à montant zéro interdite');
      }
    }

    const totalDebit  = lines.reduce((s, l) => s + l.debit,  0);
    const totalCredit = lines.reduce((s, l) => s + l.credit, 0);

    // Tolérance de 0.01€ pour les arrondis
    if (Math.abs(totalDebit - totalCredit) > 0.01) {
      throw new Error(
        `Écriture déséquilibrée : débit=${totalDebit.toFixed(2)} ≠ crédit=${totalCredit.toFixed(2)}. ` +
        `Écart : ${Math.abs(totalDebit - totalCredit).toFixed(2)}`,
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  //  3. GRAND LIVRE : soldes de tous les comptes
  // ══════════════════════════════════════════════════════════
  async getAccountBalances(
    companyId     : string,
    fiscalYearId  : string,
    accountTypes? : string[],
  ): Promise<AccountBalance[]> {
    const rows = await this.prisma.$queryRaw<any[]>`
      SELECT
        a.id          AS account_id,
        a.code        AS account_code,
        a.label       AS account_label,
        a.type        AS account_type,
        COALESCE(SUM(jl.debit),  0)::float  AS total_debit,
        COALESCE(SUM(jl.credit), 0)::float  AS total_credit
      FROM accounts a
      LEFT JOIN journal_lines   jl ON jl.account_id = a.id
      LEFT JOIN journal_entries je ON je.id = jl.entry_id
        AND je.company_id      = ${companyId}
        AND je.fiscal_year_id  = ${fiscalYearId}
        AND je.status          = 'validee'
      WHERE
        (a.company_id = ${companyId} OR a.company_id IS NULL)
        AND a.is_active = true
        ${accountTypes?.length
          ? this.prisma.$queryRaw`AND a.type = ANY(${accountTypes}::text[])`
          : this.prisma.$queryRaw``
        }
      GROUP BY a.id, a.code, a.label, a.type
      HAVING COALESCE(SUM(jl.debit), 0) > 0
          OR COALESCE(SUM(jl.credit), 0) > 0
      ORDER BY a.code
    `;

    return rows.map((row) => {
      const { solde, nature } = this.computeBalance(
        Number(row.total_debit),
        Number(row.total_credit),
        row.account_type,
      );
      return {
        account_id:    row.account_id,
        account_code:  row.account_code,
        account_label: row.account_label,
        account_type:  row.account_type,
        total_debit:   Number(row.total_debit),
        total_credit:  Number(row.total_credit),
        solde,
        nature,
      };
    });
  }

  // ══════════════════════════════════════════════════════════
  //  4. TOTAUX PAR COMPTE SUR UNE PÉRIODE
  //     Écritures validées de l'exercice, datées du début à la fin
  //     de la période (sans période : tout l'exercice).
  // ══════════════════════════════════════════════════════════
  async getPeriodTotals(
    companyId    : string,
    fiscalYearId : string,
    period?      : StatementPeriod,
  ): Promise<PeriodAccountTotals[]> {
    const from = period?.start ?? new Date('1900-01-01T00:00:00Z');
    // Fin de période incluse : jusqu'au lendemain 00:00 exclu
    const to   = period ? new Date(Date.UTC(period.end.getUTCFullYear(), period.end.getUTCMonth(), period.end.getUTCDate() + 1))
                        : new Date('9999-12-31T00:00:00Z');
    const rows = await this.prisma.$queryRaw<any[]>`
      SELECT
        a.id    AS account_id,
        a.code  AS code,
        a.label AS label,
        a.type  AS account_type,
        COALESCE(SUM(jl.debit),  0)::float AS debit,
        COALESCE(SUM(jl.credit), 0)::float AS credit
      FROM journal_lines   jl
      JOIN journal_entries je ON je.id = jl.entry_id
      JOIN accounts        a  ON a.id  = jl.account_id
      WHERE
        jl.company_id         = ${companyId}
        AND je.fiscal_year_id = ${fiscalYearId}
        AND je.status         = 'validee'
        AND je.entry_date    >= ${from}
        AND je.entry_date     < ${to}
      GROUP BY a.id, a.code, a.label, a.type
      ORDER BY a.code
    `;
    return rows.map((r) => ({
      account_id:   r.account_id,
      code:         String(r.code).trim(),
      label:        r.label,
      account_type: r.account_type,
      debit:        Number(r.debit),
      credit:       Number(r.credit),
    }));
  }

  private async systemOf(companyId: string): Promise<PlanSystem> {
    const c = await this.prisma.company.findUnique({ where: { id: companyId }, select: { accounting_system: true } });
    return (c?.accounting_system ?? 'ohada') as PlanSystem;
  }

  // ══════════════════════════════════════════════════════════
  //  5. COMPTE DE RÉSULTAT (produits − charges sur la période)
  // ══════════════════════════════════════════════════════════
  async getIncomeStatement(
    companyId    : string,
    fiscalYearId : string,
    period?      : StatementPeriod,
  ): Promise<IncomeStatement> {
    const [rows, system] = await Promise.all([
      this.getPeriodTotals(companyId, fiscalYearId, period),
      this.systemOf(companyId),
    ]);
    return incomeStatementFrom(rows, system);
  }

  // ══════════════════════════════════════════════════════════
  //  6. BILAN à la date de fin de période
  //     (cumul depuis le début de l'exercice, résultat inclus)
  // ══════════════════════════════════════════════════════════
  async getBalanceSheet(
    companyId    : string,
    fiscalYearId : string,
    period?      : StatementPeriod,
  ): Promise<BalanceSheet> {
    const [rows, system] = await Promise.all([
      this.getPeriodTotals(companyId, fiscalYearId, period),
      this.systemOf(companyId),
    ]);
    return balanceSheetFrom(rows, system);
  }

  // ══════════════════════════════════════════════════════════
  //  6. TRÉSORERIE : solde bancaire temps réel
  // ══════════════════════════════════════════════════════════
  async getCashBalance(companyId: string, fiscalYearId: string): Promise<number> {
    const result = await this.prisma.$queryRaw<any[]>`
      SELECT
        COALESCE(SUM(jl.debit), 0)::float  AS total_debit,
        COALESCE(SUM(jl.credit), 0)::float AS total_credit
      FROM journal_lines   jl
      JOIN journal_entries je ON je.id = jl.entry_id
      JOIN accounts        a  ON a.id  = jl.account_id
      WHERE
        jl.company_id      = ${companyId}
        AND je.fiscal_year_id  = ${fiscalYearId}
        AND je.status          = 'validee'
        AND a.type             = 'tresorerie'
    `;

    const { total_debit, total_credit } = result[0] ?? { total_debit: 0, total_credit: 0 };
    return Number(total_debit) - Number(total_credit);
  }

  // ══════════════════════════════════════════════════════════
  //  7. ÉVOLUTION MENSUELLE (pour les graphiques dashboard)
  // ══════════════════════════════════════════════════════════
  async getMonthlyEvolution(companyId: string, fiscalYearId: string) {
    const rows = await this.prisma.$queryRaw<any[]>`
      SELECT
        DATE_TRUNC('month', je.entry_date)   AS month,
        a.type                               AS account_type,
        COALESCE(SUM(jl.debit),  0)::float  AS total_debit,
        COALESCE(SUM(jl.credit), 0)::float  AS total_credit
      FROM journal_lines   jl
      JOIN journal_entries je ON je.id = jl.entry_id
      JOIN accounts        a  ON a.id  = jl.account_id
      WHERE
        jl.company_id      = ${companyId}
        AND je.fiscal_year_id  = ${fiscalYearId}
        AND je.status          = 'validee'
        AND a.type             IN ('produit', 'charge', 'tresorerie')
      GROUP BY month, a.type
      ORDER BY month ASC
    `;

    // Réorganiser par mois pour les graphiques
    const months: Record<string, any> = {};
    for (const row of rows) {
      const key = new Date(row.month).toISOString().slice(0, 7); // 'YYYY-MM'
      if (!months[key]) months[key] = { month: key, produits: 0, charges: 0, tresorerie: 0 };

      if (row.account_type === 'produit') {
        months[key].produits  += Number(row.total_credit) - Number(row.total_debit);
      } else if (row.account_type === 'charge') {
        months[key].charges   += Number(row.total_debit) - Number(row.total_credit);
      } else if (row.account_type === 'tresorerie') {
        months[key].tresorerie += Number(row.total_debit) - Number(row.total_credit);
      }
    }

    return Object.values(months).map((m: any) => ({
      ...m,
      resultat: m.produits - m.charges,
    }));
  }
}
