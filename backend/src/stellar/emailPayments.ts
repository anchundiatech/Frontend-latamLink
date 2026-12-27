import { prisma } from "../lib/prisma.js";
import { formatAmount } from "./amounts.js";
import {
  amountOwed,
  findCharge,
  findPayable,
  getCheckout,
  paymentOf,
  requirePayable,
  settle,
} from "./checkout.js";
import { buildContractPayment, paysWithContract } from "./contract.js";
import { DAILY_TEST_BALANCES_CAP, TEST_BALANCE, platformKeypair } from "./config.js";
import { StellarError, mensajeDeRechazo } from "./errors.js";
import { findTransaction, getAccount, submit } from "./network.js";
import {
  TX_TIMEOUT_S,
  attachSignature,
  buildCustomerPayment,
  buildFirstPayment,
  hashHex,
  parseTransaction,
  sponsorFee,
} from "./transactions.js";

// Paying with an email. The customer has a Privy account and has never heard of
// wallets, XLM or trustlines, so the server builds the whole transaction and the
// platform pays the network. The customer returns a signature, never a transaction.

/** The test balance is given once per customer, and only if it really arrived. */
async function alreadyFunded(userId: string, address: string): Promise<boolean> {
  const previous = await prisma.stellarEmailPayment.findMany({
    where: { funded: true, submittedAt: { not: null }, OR: [{ userId }, { address }] },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  const found = await Promise.all(previous.map((p) => findTransaction(p.txHash)));
  return found.includes("exitosa");
}

async function requireTestBalance(userId: string, address: string, balance: bigint, owed: bigint) {
  if (balance + TEST_BALANCE < owed || (await alreadyFunded(userId, address))) {
    throw new StellarError(422, `Insufficient balance: you have ${formatAmount(balance)} USDC`);
  }
  const today = await prisma.stellarEmailPayment.count({
    where: { funded: true, submittedAt: { gte: new Date(Date.now() - 86_400_000) } },
  });
  if (today >= DAILY_TEST_BALANCES_CAP) {
    throw new StellarError(503, "We've given out all of today's test money. Please try again tomorrow.");
  }
}

export async function startEmailPayment(userId: string, chargeId: string, address: string) {
  const charge = await findPayable(chargeId, address);

  const platform = platformKeypair().publicKey();
  if (address === platform) throw new StellarError(422, "That account cannot be used");

  const customer = await getAccount(address);
  const balance = customer?.usdc ?? 0n;
  const owed = amountOwed(charge);
  const funded = balance < owed;
  const withContract = paysWithContract(charge);
  // A contract call goes alone in its transaction: a customer who has nothing yet
  // first gets their account ready, and pays with a second signature.
  const setupOnly = withContract && funded;

  let tx;
  if (customer && !funded) {
    tx = withContract
      ? await buildContractPayment(customer.account, charge, TX_TIMEOUT_S)
      : buildCustomerPayment(customer.account, paymentOf(charge));
  } else {
    await requireTestBalance(userId, address, balance, owed);
    const source = await getAccount(platform);
    if (!source) throw new Error("The platform account does not exist on the network");
    tx = buildFirstPayment(source.account, address, setupOnly ? null : paymentOf(charge), {
      createAccount: customer === null,
      addTrustline: customer?.usdc == null,
      testBalance: TEST_BALANCE,
      buyTestBalance: (source.usdc ?? 0n) < TEST_BALANCE,
    });
  }

  const payment = await prisma.stellarEmailPayment.create({
    data: {
      chargeId,
      userId,
      address,
      funded,
      setupOnly,
      xdr: tx.toXDR(),
      txHash: hashHex(tx),
      expiresAt: new Date(Date.now() + TX_TIMEOUT_S * 1000),
    },
  });
  return {
    id: payment.id,
    hashToSign: `0x${payment.txHash}`,
    expiresAt: payment.expiresAt,
    /** SETUP: the charge is still unpaid after this one. Ask for the next. */
    step: setupOnly ? ("SETUP" as const) : ("PAY" as const),
  };
}

export async function submitEmailPayment(
  userId: string,
  chargeId: string,
  id: string,
  signature: string,
) {
  const payment = await prisma.stellarEmailPayment.findFirst({ where: { id, chargeId, userId } });
  if (!payment) throw new StellarError(404, "We couldn't find that payment");
  // Sending it again never pays twice: it returns how the first one went.
  if (payment.submittedAt) return getCheckout(chargeId);
  if (payment.expiresAt <= new Date()) {
    throw new StellarError(409, "The payment expired. Please try again.");
  }

  const tx = parseTransaction(payment.xdr);
  try {
    attachSignature(tx, payment.address, signature);
  } catch {
    throw new StellarError(422, "The signature does not match your account");
  }
  const platform = platformKeypair();
  if (payment.funded) tx.sign(platform);
  const envelope = payment.funded ? tx : sponsorFee(tx, platform);

  const { count } = await prisma.stellarEmailPayment.updateMany({
    where: { id, submittedAt: null },
    data: { submittedAt: new Date() },
  });
  if (count === 0) return getCheckout(chargeId);

  const charge = await findCharge(chargeId);
  try {
    // The charge may have changed since the transaction was built.
    requirePayable(charge, payment.address);
    if (payment.setupOnly) {
      const r = await submit(envelope);
      if (r.estado === "rechazada" && (await findTransaction(payment.txHash)) !== "exitosa") {
        console.error(`[stellar] account setup ${id} rejected:`, r.codigos.join(", "));
        throw new StellarError(422, mensajeDeRechazo(r.codigos));
      }
      return await getCheckout(chargeId);
    }
    return await settle(charge, envelope, { payer: payment.address, expires: payment.expiresAt });
  } catch (err) {
    // A StellarError means the money did not move, so the customer can retry.
    if (err instanceof StellarError) {
      await prisma.stellarEmailPayment.update({ where: { id }, data: { submittedAt: null } });
    }
    throw err;
  }
}
