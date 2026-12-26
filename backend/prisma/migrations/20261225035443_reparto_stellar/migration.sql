-- AlterTable
ALTER TABLE "stellar_charge" ADD COLUMN     "pay_expires_at" TIMESTAMP(3),
ADD COLUMN     "pay_tx_hash" TEXT,
ADD COLUMN     "payer" TEXT,
ADD COLUMN     "split_fee" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "splits" JSONB;

-- CreateTable
CREATE TABLE "stellar_split" (
    "merchant_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "percentage" INTEGER NOT NULL,

    CONSTRAINT "stellar_split_pkey" PRIMARY KEY ("merchant_id","position")
);

-- CreateIndex
CREATE UNIQUE INDEX "stellar_charge_pay_tx_hash_key" ON "stellar_charge"("pay_tx_hash");

-- AddForeignKey
ALTER TABLE "stellar_split" ADD CONSTRAINT "stellar_split_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "stellar_merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

