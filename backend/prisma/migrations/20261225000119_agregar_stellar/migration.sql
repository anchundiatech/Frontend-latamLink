-- CreateEnum
CREATE TYPE "StellarChargeStatus" AS ENUM ('PENDING', 'UNDERPAID', 'PAID');

-- CreateEnum
CREATE TYPE "StellarIntentKind" AS ENUM ('ACTIVATION', 'OWNERSHIP', 'PAYOUT');

-- CreateEnum
CREATE TYPE "StellarIntentStatus" AS ENUM ('BUILT', 'SUBMITTED', 'CONFIRMED', 'FAILED');

-- CreateTable
CREATE TABLE "stellar_merchant" (
    "id" TEXT NOT NULL,
    "privy_user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stellar_merchant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stellar_charge" (
    "id" TEXT NOT NULL,
    "merchant_id" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "received" BIGINT NOT NULL DEFAULT 0,
    "concept" TEXT,
    "memo" TEXT NOT NULL,
    "cursor" TEXT NOT NULL,
    "status" "StellarChargeStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMP(3),

    CONSTRAINT "stellar_charge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stellar_payment" (
    "operation_id" TEXT NOT NULL,
    "charge_id" TEXT NOT NULL,
    "tx_hash" TEXT NOT NULL,
    "payer" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stellar_payment_pkey" PRIMARY KEY ("operation_id")
);

-- CreateTable
CREATE TABLE "stellar_intent" (
    "id" TEXT NOT NULL,
    "merchant_id" TEXT NOT NULL,
    "kind" "StellarIntentKind" NOT NULL,
    "status" "StellarIntentStatus" NOT NULL DEFAULT 'BUILT',
    "address" TEXT NOT NULL,
    "xdr" TEXT NOT NULL,
    "tx_hash" TEXT,
    "destination" TEXT,
    "amount" BIGINT,
    "fee" BIGINT,
    "error" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stellar_intent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stellar_merchant_privy_user_id_key" ON "stellar_merchant"("privy_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "stellar_merchant_address_key" ON "stellar_merchant"("address");

-- CreateIndex
CREATE UNIQUE INDEX "stellar_charge_memo_key" ON "stellar_charge"("memo");

-- CreateIndex
CREATE INDEX "stellar_charge_merchant_id_created_at_idx" ON "stellar_charge"("merchant_id", "created_at");

-- CreateIndex
CREATE INDEX "stellar_payment_charge_id_idx" ON "stellar_payment"("charge_id");

-- CreateIndex
CREATE UNIQUE INDEX "stellar_intent_tx_hash_key" ON "stellar_intent"("tx_hash");

-- CreateIndex
CREATE INDEX "stellar_intent_merchant_id_created_at_idx" ON "stellar_intent"("merchant_id", "created_at");

-- CreateIndex
CREATE INDEX "stellar_intent_kind_created_at_idx" ON "stellar_intent"("kind", "created_at");

-- AddForeignKey
ALTER TABLE "stellar_charge" ADD CONSTRAINT "stellar_charge_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "stellar_merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stellar_payment" ADD CONSTRAINT "stellar_payment_charge_id_fkey" FOREIGN KEY ("charge_id") REFERENCES "stellar_charge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stellar_intent" ADD CONSTRAINT "stellar_intent_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "stellar_merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
