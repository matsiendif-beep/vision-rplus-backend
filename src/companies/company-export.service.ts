// ── companies/company-export.service.ts ─────────────────────
//  Export complet d'un dossier (réversibilité des données) :
//  un classeur Excel avec une feuille par type de données, lisible
//  par un humain et réimportable dans un autre logiciel.
// ─────────────────────────────────────────────────────────────
import { Injectable, NotFoundException } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { PrismaService } from '../prisma/prisma.service';

type Row = Record<string, string | number | boolean | null>;

const d   = (v: Date | null | undefined) => (v ? v.toISOString().slice(0, 10) : null);
const n   = (v: unknown) => (v == null ? null : Number(v));

/** Construit le classeur à partir des feuilles (fonction pure, testée). */
export function buildWorkbook(sheets: { name: string; rows: Row[]; headers: string[] }[]): Buffer {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows, { header: s.headers });
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

@Injectable()
export class CompanyExportService {
  constructor(private prisma: PrismaService) {}

  async exportAll(companyId: string): Promise<{ filename: string; buffer: Buffer }> {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException('Entreprise introuvable');
    const where = { company_id: companyId };

    const [accounts, years, entries, parties, assets, depreciation, banks, bankTx, budgets] = await Promise.all([
      // Comptes propres au dossier + comptes du plan standard utilisés dans ses écritures
      this.prisma.account.findMany({
        where: { OR: [{ company_id: companyId }, { journal_lines: { some: { company_id: companyId } } }] },
        orderBy: { code: 'asc' },
      }),
      this.prisma.fiscalYear.findMany({ where, orderBy: { start_date: 'asc' } }),
      this.prisma.journalEntry.findMany({
        where, orderBy: [{ entry_date: 'asc' }, { created_at: 'asc' }],
        include: { lines: { orderBy: { line_order: 'asc' }, include: { account: { select: { code: true, label: true } } } },
                   fiscal_year: { select: { label: true } } },
      }),
      this.prisma.thirdParty.findMany({ where, orderBy: { name: 'asc' }, include: { account: { select: { code: true } } } }),
      this.prisma.fixedAsset.findMany({ where, orderBy: { acquisition_date: 'asc' },
        include: { asset_account: { select: { code: true } }, depreciation_account: { select: { code: true } },
                   accumulated_account: { select: { code: true } } } }),
      this.prisma.depreciationLine.findMany({ where, orderBy: { period_start: 'asc' },
        include: { asset: { select: { name: true } }, fiscal_year: { select: { label: true } } } }),
      this.prisma.bankAccount.findMany({ where }),
      this.prisma.bankTransaction.findMany({ where, orderBy: { transaction_date: 'asc' },
        include: { bank_account: { select: { name: true } } } }),
      this.prisma.budget.findMany({ where, include: { account: { select: { code: true } }, fiscal_year: { select: { label: true } } } }),
    ]);

    const sheets = [
      { name: 'Entreprise', headers: ['champ', 'valeur'], rows: Object.entries({
          'Nom': company.name, 'Forme juridique': company.legal_form, 'Référentiel': company.accounting_system,
          'Devise': company.currency, 'Pays': company.country, 'Adresse': company.address, 'Ville': company.city,
          'Code postal': company.postal_code, 'Téléphone': company.phone, 'Email': company.email, 'Site web': company.website,
          'SIRET': company.siret, 'RCCM': company.rccm, 'NIF': company.nif, 'N° fiscal': company.tax_id,
          'Début exercice': d(company.fiscal_year_start), 'Fin exercice': d(company.fiscal_year_end),
          'Date de l\'export': new Date().toISOString(),
        }).map(([champ, valeur]) => ({ champ, valeur: valeur ?? null })) },
      { name: 'Exercices', headers: ['libelle', 'debut', 'fin', 'cloture', 'cloture_le'],
        rows: years.map((y) => ({ libelle: y.label, debut: d(y.start_date), fin: d(y.end_date), cloture: y.is_closed, cloture_le: d(y.closed_at) })) },
      { name: 'Plan comptable', headers: ['compte', 'libelle', 'type', 'referentiel', 'compte_parent', 'detail', 'actif'],
        rows: accounts.map((a) => ({ compte: a.code, libelle: a.label, type: a.type, referentiel: a.system,
          compte_parent: a.parent_code, detail: a.is_detail, actif: a.is_active })) },
      { name: 'Ecritures', headers: ['exercice', 'journal', 'date', 'piece', 'libelle_ecriture', 'statut', 'ligne', 'compte', 'libelle_compte', 'libelle_ligne', 'debit', 'credit', 'valide_le'],
        rows: entries.flatMap((e) => e.lines.map((l) => ({
          exercice: e.fiscal_year.label, journal: e.journal_type, date: d(e.entry_date), piece: e.reference,
          libelle_ecriture: e.libelle, statut: e.status, ligne: l.line_order, compte: l.account.code,
          libelle_compte: l.account.label, libelle_ligne: l.libelle, debit: n(l.debit), credit: n(l.credit),
          valide_le: d(e.validated_at),
        }))) },
      { name: 'Tiers', headers: ['nom', 'type', 'compte', 'siret', 'n_fiscal', 'email', 'telephone', 'adresse', 'ville', 'pays', 'actif'],
        rows: parties.map((t) => ({ nom: t.name, type: t.type, compte: t.account?.code ?? null, siret: t.siret, n_fiscal: t.tax_id,
          email: t.email, telephone: t.phone, adresse: t.address, ville: t.city, pays: t.country, actif: t.is_active })) },
      { name: 'Immobilisations', headers: ['nom', 'reference', 'compte_immo', 'compte_dotation', 'compte_amort', 'acquisition', 'mise_en_service', 'valeur_brute', 'valeur_residuelle', 'duree_ans', 'methode', 'statut', 'cession_le', 'prix_cession', 'fournisseur'],
        rows: assets.map((a) => ({ nom: a.name, reference: a.reference, compte_immo: a.asset_account?.code ?? null,
          compte_dotation: a.depreciation_account?.code ?? null, compte_amort: a.accumulated_account?.code ?? null,
          acquisition: d(a.acquisition_date), mise_en_service: d(a.commissioning_date), valeur_brute: n(a.gross_value),
          valeur_residuelle: n(a.residual_value), duree_ans: a.useful_life_years, methode: a.depreciation_method,
          statut: a.status, cession_le: d(a.disposal_date), prix_cession: n(a.disposal_value), fournisseur: a.supplier })) },
      { name: 'Amortissements', headers: ['immobilisation', 'exercice', 'debut', 'fin', 'valeur_brute', 'dotation', 'cumul', 'vnc', 'comptabilise'],
        rows: depreciation.map((l) => ({ immobilisation: l.asset.name, exercice: l.fiscal_year.label, debut: d(l.period_start),
          fin: d(l.period_end), valeur_brute: n(l.gross_value), dotation: n(l.depreciation_amount),
          cumul: n(l.accumulated_amount), vnc: n(l.net_book_value), comptabilise: l.is_posted })) },
      { name: 'Comptes bancaires', headers: ['nom', 'banque', 'iban', 'bic', 'numero', 'devise', 'solde'],
        rows: banks.map((b) => ({ nom: b.name, banque: b.bank_name, iban: b.iban, bic: b.bic, numero: b.account_number,
          devise: b.currency, solde: n(b.current_balance) })) },
      { name: 'Mouvements bancaires', headers: ['compte', 'date', 'date_valeur', 'libelle', 'montant', 'rapproche'],
        rows: bankTx.map((t) => ({ compte: t.bank_account.name, date: d(t.transaction_date), date_valeur: d(t.value_date),
          libelle: t.description, montant: n(t.amount), rapproche: t.is_reconciled })) },
      { name: 'Budgets', headers: ['exercice', 'compte', 'mois', 'montant', 'note'],
        rows: budgets.map((b) => ({ exercice: b.fiscal_year.label, compte: b.account.code, mois: b.month, montant: n(b.amount), note: b.note })) },
    ];

    const slug = company.name.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'dossier';
    return { filename: `vision-rplus_${slug}_${new Date().toISOString().slice(0, 10)}.xlsx`, buffer: buildWorkbook(sheets) };
  }
}
