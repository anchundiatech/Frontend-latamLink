-- CreateTable
CREATE TABLE "stellar_email_payment" (
    "id" TEXT NOT NULL,
    "charge_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "funded" BOOLEAN NOT NULL,
    "xdr" TEXT NOT NULL,
    "tx_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "submitted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stellar_email_payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stellar_email_payment_user_id_idx" ON "stellar_email_payment"("user_id");

-- CreateIndex
CREATE INDEX "stellar_email_payment_address_idx" ON "stellar_email_payment"("address");

-- CreateIndex
CREATE INDEX "stellar_email_payment_funded_submitted_at_idx" ON "stellar_email_payment"("funded", "submitted_at");

-- AddForeignKey
ALTER TABLE "stellar_email_payment" ADD CONSTRAINT "stellar_email_payment_charge_id_fkey" FOREIGN KEY ("charge_id") REFERENCES "stellar_charge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
