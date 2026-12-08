// ── tax/dsf-export.service.ts ───────────────────────────────
//  Fichier Excel de la DSF (système normal) pour un exercice :
//  reprend les états SYSCOHADA calculés par le moteur comptable.
// ─────────────────────────────────────────────────────────────
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JournalService } from '../journal/journal.service';
import { buildDsfWorkbook } from './dsf-workbook';

@Injectable()
export class DsfExportService {
  constructor(private prisma: PrismaService, private journal: JournalService) {}

  async export(companyId: string, fiscalYearId: string): Promise<{ filename: string; buffer: Buffer }> {
    const [company, fy] = await Promise.all([
      this.prisma.company.findUnique({ where: { id: companyId } }),
      this.prisma.fiscalYear.findFirst({ where: { id: fiscalYearId, company_id: companyId } }),
    ]);
    if (!company || !fy) throw new NotFoundException('Entreprise ou exercice introuvable');
    if (company.accounting_system !== 'ohada') {
      throw new BadRequestException('La DSF concerne les entreprises tenues en SYSCOHADA (OHADA).');
    }

    const [bs, is] = await Promise.all([
      this.journal.getBalanceSheet(companyId, fiscalYearId),
      this.journal.getIncomeStatement(companyId, fiscalYearId),
    ]);
    if (!bs.syscohada || !is.syscohada) throw new BadRequestException('États SYSCOHADA indisponibles pour cet exercice.');

    const n1End = bs.previous?.period?.end_date ? new Date(bs.previous.period.end_date) : null;
    const buffer = await buildDsfWorkbook({
      denomination:  company.name,
      sigle:         null,
      adresse:       [company.address, company.postal_code, company.city].filter(Boolean).join(', ') || null,
      nif:           company.nif ?? company.tax_id,
      rccm:          company.rccm,
      pays:          company.country.trim(),
      devise:        company.currency,
      exerciceDebut: fy.start_date,
      exerciceFin:   fy.end_date,
      exerciceN1Fin: n1End && !isNaN(n1End.getTime()) ? n1End : null,
    }, bs.syscohada, is.syscohada, bs.syscohada_cashflow ?? null);

    const slug = company.name.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'dossier';
    return { filename: `DSF_${slug}_${fy.end_date.toISOString().slice(0, 4)}.xlsx`, buffer };
  }
}
