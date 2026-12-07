// ── stats/stats.service.ts ───────────────────────────────────
//  Statistiques d'activité AGRÉGÉES (aucune donnée nominative ni
//  comptable d'un client) : utilisées par l'agent « Directeur ».
// ─────────────────────────────────────────────────────────────
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class StatsService {
  constructor(private prisma: PrismaService) {}

  async overview(now = new Date()) {
    const d7  = new Date(now.getTime() - 7 * DAY);
    const d30 = new Date(now.getTime() - 30 * DAY);
    const p = this.prisma;

    const [
      usersTotal, usersNew7, usersNew30, usersVerified, usersLogin7, usersLogin30, usersByPlan,
      subsByStatus,
      companiesTotal, companiesNew7, companiesNew30, companiesBySystem, companiesByCountry,
      entriesTotal, entries7, entries30, activeCompanies7, activeCompanies30,
    ] = await Promise.all([
      p.user.count(),
      p.user.count({ where: { created_at: { gte: d7 } } }),
      p.user.count({ where: { created_at: { gte: d30 } } }),
      p.user.count({ where: { is_verified: true } }),
      p.user.count({ where: { last_login_at: { gte: d7 } } }),
      p.user.count({ where: { last_login_at: { gte: d30 } } }),
      p.user.groupBy({ by: ['plan'], _count: { _all: true } }),
      p.subscription.groupBy({ by: ['plan', 'status'], _count: { _all: true } }),
      p.company.count({ where: { is_active: true } }),
      p.company.count({ where: { created_at: { gte: d7 } } }),
      p.company.count({ where: { created_at: { gte: d30 } } }),
      p.company.groupBy({ by: ['accounting_system'], where: { is_active: true }, _count: { _all: true } }),
      p.company.groupBy({ by: ['country'], where: { is_active: true }, _count: { _all: true } }),
      p.journalEntry.count(),
      p.journalEntry.count({ where: { created_at: { gte: d7 } } }),
      p.journalEntry.count({ where: { created_at: { gte: d30 } } }),
      p.journalEntry.groupBy({ by: ['company_id'], where: { created_at: { gte: d7 } } }),
      p.journalEntry.groupBy({ by: ['company_id'], where: { created_at: { gte: d30 } } }),
    ]);

    // Clés nettoyées (« Gabon » et « Gabon  » saisis à la main) puis additionnées
    const toMap = <T extends string>(rows: any[], key: T) => {
      const m: Record<string, number> = {};
      for (const r of rows) {
        const k = String(r[key] ?? '').trim() || 'non renseigné';
        m[k] = (m[k] ?? 0) + r._count._all;
      }
      return m;
    };

    return {
      generated_at: now.toISOString(),
      users: {
        total: usersTotal, new_7d: usersNew7, new_30d: usersNew30, verified: usersVerified,
        logged_in_7d: usersLogin7, logged_in_30d: usersLogin30,
        by_plan: toMap(usersByPlan, 'plan'),
      },
      subscriptions: subsByStatus.map((r: any) => ({ plan: r.plan, status: r.status, count: r._count._all })),
      companies: {
        active: companiesTotal, new_7d: companiesNew7, new_30d: companiesNew30,
        by_system: toMap(companiesBySystem, 'accounting_system'),
        by_country: toMap(companiesByCountry, 'country'),
        with_entries_7d: activeCompanies7.length,
        with_entries_30d: activeCompanies30.length,
      },
      entries: { total: entriesTotal, created_7d: entries7, created_30d: entries30 },
    };
  }
}
