import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { Account, Keypair } from "@stellar/stellar-sdk";
import { buildCustomerPayment, buildFirstPayment } from "../src/stellar/transactions.js";

const [shop, supplier, platform, customer] = Array.from({ length: 4 }, () =>
  Keypair.random().publicKey(),
) as [string, string, string, string];
const payment = {
  envios: [
    { label: "Shop", address: shop, amount: 6_000_000n },
    { label: "Supplier", address: supplier, amount: 3_968_000n },
  ],
  comision: 32_000n,
  platform,
  memo: "LL-1",
};
const setup = {
  createAccount: true,
  addTrustline: true,
  testBalance: 50_000_000n,
  buyTestBalance: false,
};
const first = (opts = {}) =>
  buildFirstPayment(new Account(platform, "1"), customer, payment, { ...setup, ...opts });

describe("stellar — paying with an email", () => {
  it("opens the account, adds the test balance and pays, in that order", () => {
    const tx = first();
    assert.equal(tx.source, platform);
    assert.deepEqual(
      tx.operations.map((o) => o.type),
      [
        "beginSponsoringFutureReserves",
        "createAccount",
        "changeTrust",
        "endSponsoringFutureReserves",
        "payment",
        "payment",
        "payment",
        "payment",
      ],
    );
  });

  it("only the test balance leaves the platform: the customer pays the charge", () => {
    const [testBalance, ...charge] = first().operations.filter((o) => o.type === "payment");
    assert.deepEqual(
      [testBalance!.source, testBalance!.destination, testBalance!.amount],
      [undefined, customer, "5.0000000"],
    );
    assert.deepEqual(
      charge.map((o) => [o.source, o.destination]),
      [shop, supplier, platform].map((destination) => [customer, destination]),
    );
  });

  it("skips what an existing account already has and buys USDC if the platform has none", () => {
    const types = first({ addTrustline: false, buyTestBalance: true }).operations.map((o) => o.type);
    assert.deepEqual(types, ["pathPaymentStrictReceive", "payment", "payment", "payment"]);
  });

  it("a customer with balance pays from their own account", () => {
    const tx = buildCustomerPayment(new Account(customer, "1"), payment);
    assert.equal(tx.source, customer);
    assert.equal(tx.operations.length, 3);
  });
});
