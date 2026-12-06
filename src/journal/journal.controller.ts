import {
  Controller, Get, Post, Patch, Delete, HttpCode, HttpStatus,
  Body, Param, Query, UseGuards, Res,
  UploadedFile, UseInterceptors, BadRequestException,
} from '@nestjs/common';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiParam, ApiConsumes } from '@nestjs/swagger';
import { JournalService }    from './journal.service';
import {
  CreateJournalEntryDto,
  UpdateJournalEntryDto,
  FilterEntriesDto,
  ReverseEntryDto,
  StatementPeriodQueryDto,
  ImportTrialBalanceDto,
} from './dto/journal.dto';
import { TrialBalanceService } from './trial-balance.service';
import { JwtAuthGuard }       from '../common/guards/jwt-auth.guard';
import { CompanyAccessGuard } from '../common/guards/company-access.guard';
import { GetUser }            from '../common/decorators';

@ApiTags('Journal & États financiers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CompanyAccessGuard)
@Controller('companies/:companyId')
export class JournalController {
  constructor(
    private readonly service: JournalService,
    private readonly trialBalance: TrialBalanceService,
  ) {}

  // ══════════════════════════════════════════════════════════
  //  JOURNAL — ÉCRITURES
  // ══════════════════════════════════════════════════════════

  // POST /companies/:companyId/entries
  @Post('entries')
  @ApiOperation({ summary: 'Saisir une nouvelle écriture comptable' })
  createEntry(
    @Param('companyId') companyId: string,
    @GetUser('id') userId: string,
    @Body() dto: CreateJournalEntryDto,
  ) {
    return this.service.createEntry(companyId, userId, dto);
  }

  // GET /companies/:companyId/entries/export-csv
  @Get('entries/export-csv')
  @ApiOperation({ summary: 'Exporter le journal en CSV (toutes les écritures avec leurs lignes)' })
  async exportCsv(
    @Param('companyId')       companyId: string,
    @Query('fiscal_year_id')  fiscalYearId: string | undefined,
    @Res() res: Response,
  ) {
    const csv      = await this.service.exportCsv(companyId, fiscalYearId);
    const filename = `journal_${companyId.slice(0, 8)}_${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send('﻿' + csv); // BOM UTF-8 pour Excel
  }

  // GET /companies/:companyId/entries
  @Get('entries')
  @ApiOperation({ summary: 'Journal comptable (liste paginée et filtrée)' })
  findAll(
    @Param('companyId') companyId: string,
    @Query() filters: FilterEntriesDto,
  ) {
    return this.service.findAllEntries(companyId, filters);
  }

  // GET /companies/:companyId/entries/:entryId
  @Get('entries/:entryId')
  @ApiOperation({ summary: 'Détail d\'une écriture avec ses lignes' })
  findOne(
    @Param('companyId') companyId: string,
    @Param('entryId')   entryId: string,
  ) {
    return this.service.findOneEntry(entryId, companyId);
  }

  // PATCH /companies/:companyId/entries/:entryId
  @Patch('entries/:entryId')
  @ApiOperation({ summary: 'Modifier une écriture en brouillon' })
  update(
    @Param('companyId') companyId: string,
    @Param('entryId')   entryId: string,
    @GetUser('id') userId: string,
    @Body() dto: UpdateJournalEntryDto,
  ) {
    return this.service.updateEntry(entryId, companyId, userId, dto);
  }

  // DELETE /companies/:companyId/entries/all-entries  ← STATIC avant :entryId
  @Delete('entries/all-entries')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Supprimer TOUTES les écritures (brouillons + validées) — remise à zéro complète' })
  deleteAllEntries(@Param('companyId') companyId: string) {
    return this.service.deleteAllEntries(companyId);
  }

  // DELETE /companies/:companyId/entries/all-drafts  ← STATIC avant :entryId
  @Delete('entries/all-drafts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Supprimer TOUS les brouillons (remise à zéro du journal)' })
  deleteAllDrafts(@Param('companyId') companyId: string) {
    return this.service.deleteAllDrafts(companyId);
  }

  // DELETE /companies/:companyId/entries/unbalanced-drafts  ← STATIC avant :entryId
  @Delete('entries/unbalanced-drafts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Supprimer tous les brouillons déséquilibrés (< 2 lignes ou débit ≠ crédit)' })
  deleteUnbalancedDrafts(@Param('companyId') companyId: string) {
    return this.service.deleteUnbalancedDrafts(companyId);
  }

  // DELETE /companies/:companyId/entries/:entryId
  @Delete('entries/:entryId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Supprimer une écriture en brouillon' })
  deleteEntry(
    @Param('companyId') companyId: string,
    @Param('entryId')   entryId: string,
  ) {
    return this.service.deleteEntry(entryId, companyId);
  }

  // POST /companies/:companyId/entries/:entryId/validate
  @Post('entries/:entryId/validate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Valider une écriture (brouillon → définitive)' })
  validate(
    @Param('companyId') companyId: string,
    @Param('entryId')   entryId: string,
    @GetUser('id') userId: string,
  ) {
    return this.service.validateEntry(entryId, companyId, userId);
  }

  // POST /companies/:companyId/entries/import-csv
  @Post('entries/import-csv')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Importer des écritures depuis un fichier CSV (format Vision R+)' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  importCsv(
    @Param('companyId') companyId: string,
    @GetUser('id') userId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('Aucun fichier fourni');
    return this.service.importCsv(companyId, userId, file.buffer);
  }

  // POST /companies/:companyId/entries/:entryId/reverse
  @Post('entries/:entryId/reverse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Contrepasser une écriture validée' })
  reverse(
    @Param('companyId') companyId: string,
    @Param('entryId')   entryId: string,
    @GetUser('id') userId: string,
    @Body() dto: ReverseEntryDto,
  ) {
    return this.service.reverseEntry(entryId, companyId, userId, dto);
  }

  // POST /companies/:companyId/fiscal-years/:fiscalYearId/trial-balance/import
  @Post('fiscal-years/:fiscalYearId/trial-balance/import')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Importer une balance des comptes (Sage, Excel ou CSV) : crée une écriture de soldes validée (journal OD) dans l’exercice choisi, avec le rapport des comptes non reconnus' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  importTrialBalance(
    @Param('companyId')    companyId: string,
    @Param('fiscalYearId') fiscalYearId: string,
    @GetUser('id') userId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: ImportTrialBalanceDto,
  ) {
    if (!file) throw new BadRequestException('Aucun fichier fourni');
    return this.trialBalance.importBalance(companyId, userId, fiscalYearId, file.buffer, {
      date: dto.date, dry_run: dto.dry_run, filename: file.originalname,
    });
  }

  // ══════════════════════════════════════════════════════════
  //  ÉTATS FINANCIERS
  // ══════════════════════════════════════════════════════════

  // GET /companies/:companyId/fiscal-years/:fiscalYearId/income-statement
  @Get('fiscal-years/:fiscalYearId/income-statement')
  @ApiOperation({ summary: 'Compte de résultat sur une période (start_date, end_date), avec colonne N-1 ; postes SYSCOHADA pour une entreprise OHADA' })
  getIncomeStatement(
    @Param('companyId')    companyId: string,
    @Param('fiscalYearId') fiscalYearId: string,
    @Query() q: StatementPeriodQueryDto,
  ) {
    return this.service.getIncomeStatement(companyId, fiscalYearId, q);
  }

  // GET /companies/:companyId/fiscal-years/:fiscalYearId/balance-sheet
  @Get('fiscal-years/:fiscalYearId/balance-sheet')
  @ApiOperation({ summary: 'Bilan à la date end_date (cumul depuis le début de l’exercice), avec colonne N-1 ; postes SYSCOHADA pour une entreprise OHADA' })
  getBalanceSheet(
    @Param('companyId')    companyId: string,
    @Param('fiscalYearId') fiscalYearId: string,
    @Query() q: StatementPeriodQueryDto,
  ) {
    return this.service.getBalanceSheet(companyId, fiscalYearId, q);
  }

  // GET /companies/:companyId/fiscal-years/:fiscalYearId/dashboard
  @Get('fiscal-years/:fiscalYearId/dashboard')
  @ApiOperation({ summary: 'Dashboard financier : trésorerie, résultat, évolution mensuelle' })
  getDashboard(
    @Param('companyId')    companyId: string,
    @Param('fiscalYearId') fiscalYearId: string,
  ) {
    return this.service.getDashboard(companyId, fiscalYearId);
  }
}
