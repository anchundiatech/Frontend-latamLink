-- AlterTable
ALTER TABLE "stellar_charge" ADD COLUMN     "contract" TEXT,
ADD COLUMN     "contract_charge" TEXT,
ADD COLUMN     "contract_ledger" INTEGER;

-- AlterTable
ALTER TABLE "stellar_email_payment" ADD COLUMN     "setup_only" BOOLEAN NOT NULL DEFAULT false;
