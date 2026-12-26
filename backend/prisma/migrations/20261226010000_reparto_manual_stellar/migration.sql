-- CreateEnum
CREATE TYPE "StellarSplitMode" AS ENUM ('MANUAL', 'AUTOMATIC');

-- AlterEnum
ALTER TYPE "StellarIntentKind" ADD VALUE 'DISTRIBUTION';

-- AlterTable
ALTER TABLE "stellar_charge" ADD COLUMN     "distribution_id" TEXT,
ADD COLUMN     "manual_splits" JSONB,
ADD COLUMN     "split_discarded_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "stellar_merchant" ADD COLUMN     "split_mode" "StellarSplitMode" NOT NULL DEFAULT 'MANUAL';

-- CreateIndex
CREATE INDEX "stellar_charge_distribution_id_idx" ON "stellar_charge"("distribution_id");

-- AddForeignKey
ALTER TABLE "stellar_charge" ADD CONSTRAINT "stellar_charge_distribution_id_fkey" FOREIGN KEY ("distribution_id") REFERENCES "stellar_intent"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Quien ya tenía un reparto configurado eligió el que se hace en el pago: se
-- conserva. El manual es el modo inicial de los demás.
UPDATE "stellar_merchant" SET "split_mode" = 'AUTOMATIC'
WHERE "id" IN (SELECT "merchant_id" FROM "stellar_split");
