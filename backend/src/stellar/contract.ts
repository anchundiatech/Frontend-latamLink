import { createHash, randomBytes } from "node:crypto";
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  FeeBumpTransaction,
  type Transaction,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { StellarCharge } from "../../generated/prisma/index.js";
import { prisma } from "../lib/prisma.js";
import { NETWORK_PASSPHRASE, POS_CONTRACT, sorobanRpc } from "./config.js";
import { StellarError } from "./errors.js";
import type { Destino } from "./splits.js";
import { CHECKOUT_TIMEOUT_S } from "./transactions.js";

// Payments through the Soroban contract (contracts/latamlink-pos). The charge
// travels inside the call and its hash is its id on the network, so the payment
// says by itself what it is for: no memo, and nothing to register beforehand.

/** What the contract calls `Charge`, encoded as it will travel in the call. */
export function encodeCharge(charge: {
  merchant: string;
  amount: bigint;
  shares: Pick<Destino, "address" | "percentage">[];
  expiresAt: Date;
  nonce?: Buffer;
}): string {
  return struct({
    merchant: address(charge.merchant),
    amount: nativeToScVal(charge.amount, { type: "i128" }),
    shares: xdr.ScVal.scvVec(
      charge.shares.map((s) =>
        struct({
          to: address(s.address),
          bps: nativeToScVal(s.percentage * 100, { type: "u32" }),
        }),
      ),
    ),
    expires_at: nativeToScVal(BigInt(Math.floor(charge.expiresAt.getTime() / 1000)), {
      type: "u64",
    }),
    nonce: xdr.ScVal.scvBytes(charge.nonce ?? randomBytes(16)),
  }).toXDR("base64");
}

const address = (a: string) => new Address(a).toScVal();
const symbol = (s: string) => xdr.ScVal.scvSymbol(s);
/** The network requires the fields of a struct in alphabetical order. */
const struct = (fields: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((key) => new xdr.ScMapEntry({ key: symbol(key), val: fields[key]! })),
  );

/** Same id the contract computes and publishes in its event. */
export const chargeIdOf = (encoded: string): string =>
  createHash("sha256").update(Buffer.from(encoded, "base64")).digest("hex");

/**
 * What a new charge needs to be paid through the contract, or null to use the
 * classic payment: without a contract configured, or if its node does not
 * answer, the shop must still be able to charge.
 */
export async function newContractCharge(charge: Parameters<typeof encodeCharge>[0]) {
  if (!POS_CONTRACT) return null;
  try {
    const { sequence } = await sorobanRpc.getLatestLedger();
    return {
      contract: POS_CONTRACT,
      contractCharge: encodeCharge(charge),
      contractLedger: sequence,
    };
  } catch (err) {
    console.error("[stellar] contract unavailable, using the classic payment:", err);
    return null;
  }
}

type ContractCharge = StellarCharge & {
  contract: string;
  contractCharge: string;
  contractLedger: number;
};

const hasContract = (charge: StellarCharge): charge is ContractCharge =>
  charge.contract !== null && charge.contractCharge !== null && charge.contractLedger !== null;

/** The contract only takes the whole amount: the rest of a partial payment goes the classic way. */
export const paysWithContract = (charge: StellarCharge): charge is ContractCharge =>
  hasContract(charge) && charge.received === 0n;

const payCall = (charge: ContractCharge, payer: string) =>
  new Contract(charge.contract).call(
    "pay",
    address(payer),
    xdr.ScVal.fromXDR(charge.contractCharge, "base64"),
  );

// ── Building and checking the call ──

const ATTEMPTS = 5;
const RETRY_MS = 1000;

/** Our contract numbers its errors from 101; the token contract, from 1. */
function rejection(message: string): StellarError | null {
  const code = /Error\(Contract, #(\d+)\)/.exec(message)?.[1];
  if (code === "104") return new StellarError(409, "This charge has already been paid");
  if (code === "103") {
    return new StellarError(410, "This charge has expired. Ask for a new QR code.");
  }
  return null;
}

/**
 * Builds the payment and simulates it, which is how a contract call learns its
 * network fee. The node can be a few seconds behind an account that was just
 * created, so what it rejects is tried again.
 */
export async function buildContractPayment(
  payer: Account,
  charge: StellarCharge,
  timeout: number,
): Promise<Transaction> {
  if (!paysWithContract(charge)) throw new Error("This charge is not paid through the contract");
  const tx = new TransactionBuilder(payer, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(payCall(charge, payer.accountId()))
    .setTimeout(timeout)
    .build();
  for (let attempt = 1; ; attempt++) {
    try {
      return await sorobanRpc.prepareTransaction(tx);
    } catch (err) {
      const rejected = rejection(String(err));
      if (rejected) throw rejected;
      if (attempt === ATTEMPTS) throw err;
      await new Promise((r) => setTimeout(r, RETRY_MS));
    }
  }
}

/** A normal payment costs about 25 000. The platform pays it, so it has a limit. */
const MAX_NETWORK_FEE = 1_000_000n;

const innerOf = (tx: Transaction | FeeBumpTransaction): Transaction =>
  tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx;

export const isContractCall = (tx: Transaction | FeeBumpTransaction): boolean =>
  innerOf(tx).operations[0]?.type === "invokeHostFunction";

/** Checks that what the customer signed is exactly the payment of this charge. */
export function isContractPayment(tx: Transaction, charge: StellarCharge): boolean {
  if (!paysWithContract(charge) || tx.source.startsWith("M")) return false;
  const expires = Number(tx.timeBounds?.maxTime ?? 0);
  const now = Date.now() / 1000;
  if (expires <= now || expires > now + CHECKOUT_TIMEOUT_S + 60) return false;
  if (BigInt(tx.fee) > MAX_NETWORK_FEE) return false;

  const [op, ...others] = tx.operations;
  if (op?.type !== "invokeHostFunction" || op.source || others.length > 0) return false;
  const expected = new TransactionBuilder(new Account(tx.source, "0"), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(payCall(charge, tx.source))
    .setTimeout(60)
    .build().operations[0]!;
  return (
    expected.type === "invokeHostFunction" &&
    expected.func.toXDR("base64") === op.func.toXDR("base64")
  );
}

// ── Recording the payment ──

/**
 * The contract accepts one payment per charge, so its id identifies the payment.
 * That way it is counted once, whether we sent it or found it on the network.
 */
export async function recordContractPayment(
  charge: StellarCharge,
  payment: { txHash: string; payer: string },
): Promise<void> {
  const operationId = `contract:${chargeIdOf(charge.contractCharge!)}`;
  await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT id FROM stellar_charge WHERE id = ${charge.id} FOR UPDATE`;
    const { count } = await db.stellarPayment.createMany({
      data: [{ operationId, chargeId: charge.id, amount: charge.amount, ...payment }],
      skipDuplicates: true,
    });
    if (count === 0) return;
    await db.stellarCharge.update({
      where: { id: charge.id },
      data: { status: "PAID", received: { increment: charge.amount }, paidAt: new Date() },
    });
  });
}

/** Nodes keep events for days, but a charge can only be paid during minutes. */
const SEARCH_MS = 86_400_000;

/**
 * Looks for the payment on the network, by charge id. Finds it even if the
 * customer's wallet sent it on its own. Returns whether the charge is paid.
 */
export async function syncContractCharge(charge: StellarCharge): Promise<boolean> {
  if (!hasContract(charge)) return false;
  if (Date.now() - charge.createdAt.getTime() > SEARCH_MS) return false;
  let events;
  try {
    ({ events } = await sorobanRpc.getEvents({
      startLedger: charge.contractLedger,
      filters: [
        {
          type: "contract",
          contractIds: [charge.contract],
          topics: [
            [
              symbol("charge_paid").toXDR("base64"),
              xdr.ScVal.scvBytes(Buffer.from(chargeIdOf(charge.contractCharge), "hex")).toXDR(
                "base64",
              ),
              "*",
            ],
          ],
        },
      ],
      limit: 1,
    }));
  } catch (err) {
    // The classic payment does not depend on this node: do not block the POS.
    console.error(`[stellar] could not read the contract events of ${charge.id}:`, err);
    return false;
  }
  const [event] = events;
  if (!event) return false;
  const { payer } = scValToNative(event.value) as { payer: string };
  await recordContractPayment(charge, { txHash: event.txHash, payer });
  return true;
}

