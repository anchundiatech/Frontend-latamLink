import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { StellarCharge } from "../generated/prisma/index.js";
import { NETWORK_PASSPHRASE } from "../src/stellar/config.js";
import {
  chargeIdOf,
  encodeCharge,
  isContractCall,
  isContractPayment,
  paysWithContract,
} from "../src/stellar/contract.js";
import { repartir } from "../src/stellar/splits.js";
import { buildFirstPayment, sponsorFee } from "../src/stellar/transactions.js";

const [shop, supplier, savings] = Array.from({ length: 3 }, () => Keypair.random().publicKey()) as [
  string,
  string,
  string,
];
const customer = Keypair.random();
const contract = StrKey.encodeContract(Buffer.alloc(32, 1));
const details = {
  merchant: shop,
  amount: 25_000_000n,
  shares: [
    { address: shop, percentage: 60 },
    { address: supplier, percentage: 40 },
  ],
  expiresAt: new Date(1_800_000_000_999),
  nonce: Buffer.alloc(16, 7),
};
const encoded = encodeCharge(details);
const charge = (extra: Partial<StellarCharge> = {}) =>
  ({
    contract,
    contractCharge: encoded,
    contractLedger: 1,
    received: 0n,
    ...extra,
  }) as StellarCharge;

const call = (payer: string, contractCharge = encoded, id = contract) =>
  new Contract(id).call(
    "pay",
    new Address(payer).toScVal(),
    xdr.ScVal.fromXDR(contractCharge, "base64"),
  );
function signed(ops = [call(customer.publicKey())], { fee = "100", timeout = 300 } = {}) {
  const b = new TransactionBuilder(new Account(customer.publicKey(), "5"), {
    fee,
    networkPassphrase: NETWORK_PASSPHRASE,
  });
  ops.forEach((o) => b.addOperation(o));
  const tx = b.setTimeout(timeout).build();
  tx.sign(customer);
  return tx;
}

describe("stellar — paying through the contract", () => {
  it("encodes the charge the way the contract declares it", () => {
    const native = scValToNative(xdr.ScVal.fromXDR(encoded, "base64"));
    assert.deepEqual(Object.keys(native), ["amount", "expires_at", "merchant", "nonce", "shares"]);
    assert.deepEqual([native.merchant, native.amount], [shop, 25_000_000n]);
    assert.equal(native.expires_at, 1_800_000_000n);
    assert.deepEqual(native.shares, [
      { bps: 6000, to: shop },
      { bps: 4000, to: supplier },
    ]);
  });

  it("two equal sales are different charges", () => {
    const sale = { ...details, nonce: undefined };
    assert.notEqual(chargeIdOf(encodeCharge(sale)), chargeIdOf(encodeCharge(sale)));
    assert.equal(chargeIdOf(encodeCharge(details)), chargeIdOf(encoded));
  });

  it("accepts the payment of this charge", () => {
    assert.equal(isContractPayment(signed(), charge()), true);
  });

  it("rejects any other call", () => {
    const cheaper = encodeCharge({ ...details, amount: 1n });
    const elsewhere = encodeCharge({ ...details, shares: [] });
    const otherContract = StrKey.encodeContract(Buffer.alloc(32, 2));
    const payer = customer.publicKey();
    const transfer = Operation.payment({ destination: shop, asset: Asset.native(), amount: "1" });
    const cases = {
      amount: signed([call(payer, cheaper)]),
      split: signed([call(payer, elsewhere)]),
      contract: signed([call(payer, encoded, otherContract)]),
      "someone else pays": signed([call(supplier)]),
      "not a call": signed([transfer]),
      "extra operation": signed([call(payer), transfer]),
      "network fee": signed(undefined, { fee: "1000001" }),
      expiration: signed(undefined, { timeout: 3600 }),
    };
    for (const [name, tx] of Object.entries(cases)) {
      assert.equal(isContractPayment(tx, charge()), false, name);
    }
  });

  it("only takes whole payments, and only for charges created with a contract", () => {
    assert.equal(paysWithContract(charge()), true);
    assert.equal(paysWithContract(charge({ received: 1n })), false);
    assert.equal(paysWithContract(charge({ contract: null })), false);
    assert.equal(isContractPayment(signed(), charge({ received: 1n })), false);
  });

  it("recognizes a contract call with the network fee paid by the platform", () => {
    assert.equal(isContractCall(sponsorFee(signed(), Keypair.random())), true);
  });

  it("a new customer's account is set up without paying", () => {
    const tx = buildFirstPayment(new Account(shop, "1"), customer.publicKey(), null, {
      createAccount: true,
      addTrustline: true,
      testBalance: 50_000_000n,
      buyTestBalance: false,
    });
    assert.deepEqual(
      tx.operations.map((o) => o.type),
      [
        "beginSponsoringFutureReserves",
        "createAccount",
        "changeTrust",
        "endSponsoringFutureReserves",
        "payment",
      ],
    );
  });

  // Same case as rounding_goes_to_the_first_share in contracts/latamlink-pos: the
  // POS shows what this computes, and the contract is what moves the money.
  it("splits exactly like the contract", () => {
    const { envios, comision } = repartir(
      10_000_001n,
      [
        { label: "", address: supplier, percentage: 33 },
        { label: "", address: savings, percentage: 33 },
        { label: "", address: shop, percentage: 34 },
      ],
      shop,
      80,
    );
    assert.deepEqual(
      envios.map((e) => e.amount),
      [3_273_600n, 3_273_600n, 3_400_000n],
    );
    assert.equal(comision, 52_801n);
  });
});
