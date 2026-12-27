import { randomBytes } from "node:crypto";
import {
  Account,
  Asset,
  BASE_FEE,
  type FeeBumpTransaction,
  type Keypair,
  Memo,
  Operation,
  Transaction,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE, USDC } from "./config.js";
import { formatAmount } from "./amounts.js";
import type { Envio } from "./splits.js";

/** Vida de una transacción armada: alcanza para firmar y acota los reintentos. */
export const TX_TIMEOUT_S = 180;
// Máximo por operación; la red cobra lo que corresponda, normalmente el mínimo.
const MAX_FEE = "10000";

function builder(source: Account, fee: string): TransactionBuilder {
  return new TransactionBuilder(source, { fee, networkPassphrase: NETWORK_PASSPHRASE });
}

/**
 * Deja una cuenta lista para cobrar USDC sin que el comerciante tenga XLM: la
 * plataforma patrocina las reservas. Requiere la firma de ambos.
 */
export function buildActivation(
  platform: Account,
  address: string,
  opts: { createAccount: boolean },
): Transaction {
  const tx = builder(platform, MAX_FEE).addOperation(
    Operation.beginSponsoringFutureReserves({ sponsoredId: address }),
  );
  if (opts.createAccount) {
    tx.addOperation(Operation.createAccount({ destination: address, startingBalance: "0" }));
  }
  return tx
    .addOperation(Operation.changeTrust({ asset: USDC, source: address }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: address }))
    .setTimeout(TX_TIMEOUT_S)
    .build();
}

/**
 * Para una cuenta que ya puede cobrar USDC solo falta probar que es del
 * usuario. Lleva secuencia 0, así que la red nunca la aceptaría.
 */
export function buildOwnershipProof(address: string): Transaction {
  return builder(new Account(address, "-1"), BASE_FEE)
    .addOperation(Operation.manageData({ name: "latamlink.pay auth", value: randomBytes(32) }))
    .setTimeout(TX_TIMEOUT_S)
    .build();
}

export function buildPayout(
  merchant: Account,
  params: {
    destination: string;
    platform: string;
    neto: bigint;
    comision: bigint;
    memo?: string;
  },
): Transaction {
  const tx = builder(merchant, BASE_FEE).addOperation(
    Operation.payment({
      destination: params.destination,
      asset: USDC,
      amount: formatAmount(params.neto),
    }),
  );
  if (params.comision > 0n) {
    tx.addOperation(
      Operation.payment({
        destination: params.platform,
        asset: USDC,
        amount: formatAmount(params.comision),
      }),
    );
  }
  if (params.memo) tx.addMemo(Memo.text(params.memo));
  return tx.setTimeout(TX_TIMEOUT_S).build();
}

/** Vida del pago de un cliente: conecta su wallet y revisa antes de firmar. */
export const CHECKOUT_TIMEOUT_S = 300;

export interface PagoRepartido {
  envios: Envio[];
  comision: bigint;
  platform: string;
  memo: string;
}

function conReparto(
  tx: TransactionBuilder,
  pago: PagoRepartido,
  source?: string,
): TransactionBuilder {
  const envios = [...pago.envios, { address: pago.platform, amount: pago.comision }];
  for (const { address, amount } of envios) {
    if (amount === 0n) continue;
    tx.addOperation(
      Operation.payment({ destination: address, asset: USDC, amount: formatAmount(amount), source }),
    );
  }
  return tx.addMemo(Memo.text(pago.memo));
}

/** Pago del cliente: un envío por destino, todos en la misma transacción. */
export function buildSplitPayment(cliente: Account, pago: PagoRepartido): Transaction {
  return conReparto(builder(cliente, BASE_FEE), pago).setTimeout(CHECKOUT_TIMEOUT_S).build();
}

/** Reparto manual: lo firma el comerciante desde su cuenta y la red la paga la plataforma. */
export function buildDistribution(merchant: Account, pago: PagoRepartido): Transaction {
  return conReparto(builder(merchant, BASE_FEE), pago).setTimeout(TX_TIMEOUT_S).build();
}

/** Payment signed with an email account. The platform pays the network fee. */
export function buildCustomerPayment(customer: Account, pago: PagoRepartido): Transaction {
  return conReparto(builder(customer, BASE_FEE), pago).setTimeout(TX_TIMEOUT_S).build();
}

// Test USDC is bought with test XLM when the platform has none left. The limit
// only protects the platform from a broken price.
const MAX_XLM_FOR_TEST_BALANCE = "200";

/**
 * First payment of a customer who has nothing yet. One transaction opens the
 * account, adds the test balance and pays, so they sign once and it either all
 * happens or none of it does. Needs both signatures. Without `pago` it only
 * leaves the account ready: a contract call cannot share a transaction.
 */
export function buildFirstPayment(
  platform: Account,
  customer: string,
  pago: PagoRepartido | null,
  opts: {
    createAccount: boolean;
    addTrustline: boolean;
    testBalance: bigint;
    buyTestBalance: boolean;
  },
): Transaction {
  const tx = builder(platform, MAX_FEE);
  if (opts.addTrustline) {
    tx.addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: customer }));
    if (opts.createAccount) {
      tx.addOperation(Operation.createAccount({ destination: customer, startingBalance: "0" }));
    }
    tx.addOperation(Operation.changeTrust({ asset: USDC, source: customer }));
    tx.addOperation(Operation.endSponsoringFutureReserves({ source: customer }));
  }
  const amount = formatAmount(opts.testBalance);
  tx.addOperation(
    opts.buyTestBalance
      ? Operation.pathPaymentStrictReceive({
          sendAsset: Asset.native(),
          sendMax: MAX_XLM_FOR_TEST_BALANCE,
          destination: customer,
          destAsset: USDC,
          destAmount: amount,
        })
      : Operation.payment({ destination: customer, asset: USDC, amount }),
  );
  if (pago) conReparto(tx, pago, customer);
  return tx.setTimeout(TX_TIMEOUT_S).build();
}

/**
 * Comprueba que lo firmado sea exactamente el reparto esperado. No compara campo
 * por campo: arma de nuevo la transacción con los datos que sí elige el cliente
 * (cuenta, secuencia, vencimiento y comisión de red) y exige el mismo hash.
 */
export function esPagoRepartido(tx: Transaction, pago: PagoRepartido): boolean {
  const vence = Number(tx.timeBounds?.maxTime ?? 0);
  const ahora = Date.now() / 1000;
  // Con vencimiento lejano, un envío incierto dejaría el cobro trabado.
  if (vence <= ahora || vence > ahora + CHECKOUT_TIMEOUT_S + 60) return false;
  if (tx.operations.length === 0 || tx.source.startsWith("M")) return false;

  const esperada = conReparto(
    new TransactionBuilder(new Account(tx.source, (BigInt(tx.sequence) - 1n).toString()), {
      fee: (BigInt(tx.fee) / BigInt(tx.operations.length)).toString(),
      networkPassphrase: NETWORK_PASSPHRASE,
      timebounds: tx.timeBounds,
    }),
    pago,
  ).build();
  return hashHex(esperada) === hashHex(tx);
}

export function parseTransaction(xdr: string): Transaction {
  const tx = TransactionBuilder.fromXDR(xdr, NETWORK_PASSPHRASE);
  if (!(tx instanceof Transaction)) throw new Error("Expected a simple transaction");
  return tx;
}

/** Agrega la firma del usuario; lanza si no corresponde a esa cuenta y transacción. */
export function attachSignature(tx: Transaction, address: string, signatureHex: string): void {
  tx.addSignature(address, Buffer.from(signatureHex.replace(/^0x/, ""), "hex").toString("base64"));
}

/** La plataforma paga la red de una transacción que ya firmó el comerciante. */
export function sponsorFee(tx: Transaction, platform: Keypair): FeeBumpTransaction {
  const bump = TransactionBuilder.buildFeeBumpTransaction(
    platform,
    MAX_FEE,
    tx,
    NETWORK_PASSPHRASE,
  );
  bump.sign(platform);
  return bump;
}

export function hashHex(tx: Transaction | FeeBumpTransaction): string {
  return Buffer.from(tx.hash()).toString("hex");
}
