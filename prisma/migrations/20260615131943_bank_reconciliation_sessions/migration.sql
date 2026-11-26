-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('open', 'closed');

-- DropForeignKey
ALTER TABLE "bank_accounts" DROP CONSTRAINT "bank_accounts_company_id_fkey";

-- DropForeignKey
ALTER TABLE "bank_transactions" DROP CONSTRAINT "bank_transactions_bank_account_id_fkey";

-- DropForeignKey
ALTER TABLE "bank_transactions" DROP CONSTRAINT "bank_transactions_journal_line_id_fkey";

-- DropForeignKey
ALTER TABLE "depreciation_lines" DROP CONSTRAINT "depreciation_lines_asset_id_fkey";

-- DropForeignKey
ALTER TABLE "depreciation_lines" DROP CONSTRAINT "depreciation_lines_fiscal_year_id_fkey";

-- DropForeignKey
ALTER TABLE "documents" DROP CONSTRAINT "documents_company_id_fkey";

-- DropForeignKey
ALTER TABLE "documents" DROP CONSTRAINT "documents_journal_entry_id_fkey";

-- DropForeignKey
ALTER TABLE "documents" DROP CONSTRAINT "documents_uploaded_by_fkey";

-- DropForeignKey
ALTER TABLE "export_logs" DROP CONSTRAINT "export_logs_company_id_fkey";

-- DropForeignKey
ALTER TABLE "export_logs" DROP CONSTRAINT "export_logs_fiscal_year_id_fkey";

-- DropForeignKey
ALTER TABLE "export_logs" DROP CONSTRAINT "export_logs_user_id_fkey";

-- DropForeignKey
ALTER TABLE "fixed_assets" DROP CONSTRAINT "fixed_assets_accumulated_account_id_fkey";

-- DropForeignKey
ALTER TABLE "fixed_assets" DROP CONSTRAINT "fixed_assets_asset_account_id_fkey";

-- DropForeignKey
ALTER TABLE "fixed_assets" DROP CONSTRAINT "fixed_assets_company_id_fkey";

-- DropForeignKey
ALTER TABLE "fixed_assets" DROP CONSTRAINT "fixed_assets_depreciation_account_id_fkey";

-- DropForeignKey
ALTER TABLE "sync_queue" DROP CONSTRAINT "sync_queue_company_id_fkey";

-- DropForeignKey
ALTER TABLE "sync_queue" DROP CONSTRAINT "sync_queue_user_id_fkey";

-- DropForeignKey
ALTER TABLE "tax_declarations" DROP CONSTRAINT "tax_declarations_company_id_fkey";

-- DropForeignKey
ALTER TABLE "tax_declarations" DROP CONSTRAINT "tax_declarations_fiscal_year_id_fkey";

-- DropIndex
DROP INDEX "bank_transactions_bank_account_idx";

-- DropIndex
DROP INDEX "bank_transactions_reconciled_idx";

-- DropIndex
DROP INDEX "depreciation_lines_asset_id_idx";

-- DropIndex
DROP INDEX "documents_company_id_idx";

-- DropIndex
DROP INDEX "documents_journal_entry_id_idx";

-- DropIndex
DROP INDEX "export_logs_company_id_idx";

-- DropIndex
DROP INDEX "financial_indicators_company_idx";

-- DropIndex
DROP INDEX "fixed_assets_company_id_idx";

-- DropIndex
DROP INDEX "fixed_assets_status_idx";

-- DropIndex
DROP INDEX "sync_queue_device_id_idx";

-- DropIndex
DROP INDEX "tax_declarations_company_id_idx";

-- DropIndex
DROP INDEX "tax_declarations_status_idx";

-- AlterTable
ALTER TABLE "bank_accounts" ADD COLUMN     "gl_account_id" TEXT,
ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "bank_transactions" ADD COLUMN     "reconciliation_session_id" TEXT;

-- AlterTable
ALTER TABLE "documents" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "fixed_assets" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "tax_declarations" ALTER COLUMN "updated_at" DROP DEFAULT;

-- CreateTable
CREATE TABLE "bank_reconciliation_sessions" (
    "id" TEXT NOT NULL,
    "bank_account_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "opening_balance" DECIMAL(18,2) NOT NULL,
    "statement_balance" DECIMAL(18,2) NOT NULL,
    "status" "ReconciliationStatus" NOT NULL DEFAULT 'open',
    "notes" TEXT,
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_reconciliation_sessions_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_asset_account_id_fkey" FOREIGN KEY ("asset_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_depreciation_account_id_fkey" FOREIGN KEY ("depreciation_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_accumulated_account_id_fkey" FOREIGN KEY ("accumulated_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depreciation_lines" ADD CONSTRAINT "depreciation_lines_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "fixed_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depreciation_lines" ADD CONSTRAINT "depreciation_lines_fiscal_year_id_fkey" FOREIGN KEY ("fiscal_year_id") REFERENCES "fiscal_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_declarations" ADD CONSTRAINT "tax_declarations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_declarations" ADD CONSTRAINT "tax_declarations_fiscal_year_id_fkey" FOREIGN KEY ("fiscal_year_id") REFERENCES "fiscal_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_gl_account_id_fkey" FOREIGN KEY ("gl_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_journal_line_id_fkey" FOREIGN KEY ("journal_line_id") REFERENCES "journal_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_reconciliation_session_id_fkey" FOREIGN KEY ("reconciliation_session_id") REFERENCES "bank_reconciliation_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_reconciliation_sessions" ADD CONSTRAINT "bank_reconciliation_sessions_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "export_logs" ADD CONSTRAINT "export_logs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "export_logs" ADD CONSTRAINT "export_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "export_logs" ADD CONSTRAINT "export_logs_fiscal_year_id_fkey" FOREIGN KEY ("fiscal_year_id") REFERENCES "fiscal_years"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_queue" ADD CONSTRAINT "sync_queue_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_queue" ADD CONSTRAINT "sync_queue_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "dsf_mappings_system_code_line_key" RENAME TO "dsf_mappings_accounting_system_account_code_start_dsf_line_key";

-- RenameIndex
ALTER INDEX "sync_queue_status_created_idx" RENAME TO "sync_queue_status_created_at_idx";
