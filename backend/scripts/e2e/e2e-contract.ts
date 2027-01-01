// Payments through the Soroban contract, over HTTP and against testnet: a shop
// that splits its sales, customers with an email and with a wallet, and the
// abuses that must fail. Needs DATABASE_URL, setup:stellar and STELLAR_POS_CONTRACT.
import { strict as assert } from "node:assert";
import { Asset, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { prisma } from "../../src/lib/prisma.js";
import {
  NETWORK_PASSPHRASE,
  POS_CONTRACT,
  USDC,
  horizon,
  platformKeypair,
  sorobanRpc,
} from "../../src/stellar/config.js";
import { submit as submitToNetwork } from "../../src/stellar/network.js";
import { parseTransaction, sponsorFee } from "../../src/stellar/transactions.js";
import { payWithEmail, signHash, signXdr, startService } from "../stellarHarness.js";

assert.ok(POS_CONTRACT, "Set STELLAR_POS_CONTRACT: pnpm run deploy:contract");
const service = await startService();
const { page } = service;
const started = Date.now();
const ok = (step: string, extra = "") =>
  console.log(`✓ [${((Date.now() - started) / 1000).toFixed(0)}s] ${step} ${extra}`);

const [shopKey, supplier, savings, walletKey, emailKey] = Array.from({ length: 5 }, () =>
  Keypair.random(),
) as [Keypair, Keypair, Keypair, Keypair, Keypair];
const platform = platformKeypair();

async function balances(key: Keypair) {
  const { balances: lines } = await horizon.loadAccount(key.publicKey());
  const find = (type: "native" | "usdc") =>
    lines.find((b) => (type === "native" ? b.asset_type === "native" : "asset_code" in b));
  return { usdc: find("usdc")?.balance, xlm: Number(find("native")?.balance) };
}
const usdc = (keys: Keypair[]) =>
  Promise.all(keys.map(async (k) => (await balances(k)).usdc));

try {
  // Accounts that already use USDC: the shop's partners and a customer with a
  // wallet. None of them has any XLM to spend.
  const setup = new TransactionBuilder(await horizon.loadAccount(platform.publicKey()), {
    fee: "10000",
    networkPassphrase: NETWORK_PASSPHRASE,
  });
  const ready = [supplier, savings, walletKey];
  for (const key of ready) {
    const source = key.publicKey();
    setup
      .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: source }))
      .addOperation(Operation.createAccount({ destination: source, startingBalance: "0" }))
      .addOperation(Operation.changeTrust({ asset: USDC, source }))
      .addOperation(Operation.endSponsoringFutureReserves({ source }));
  }
  setup.addOperation(
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: "300",
      destination: walletKey.publicKey(),
      destAsset: USDC,
      destAmount: "5",
    }),
  );
  const setupTx = setup.setTimeout(60).build();
  setupTx.sign(platform, ...ready);
  await horizon.submitTransaction(setupTx);

  const shop = await service.user("shop");
  const activation = await shop("POST", "/activation", {
    address: shopKey.publicKey(),
    name: "Café Ana",
  });
  assert.equal(activation.status, 201, JSON.stringify(activation.body));
  const active = await shop(
    "POST",
    `/intents/${activation.body.id}/submit`,
    signHash(shopKey, activation.body.hashToSign),
  );
  assert.equal(active.body.status, "CONFIRMED", JSON.stringify(active.body));
  const splits = [
    { label: "Shop", address: shopKey.publicKey(), percentage: 60 },
    { label: "Supplier", address: supplier.publicKey(), percentage: 30 },
    { label: "Savings", address: savings.publicKey(), percentage: 10 },
  ];
  assert.equal((await shop("POST", "/splits", { splits, mode: "AUTOMATIC" })).status, 200);
  ok("a shop that splits its sales, with 0 XLM");

  const sell = async (amount: string) => {
    const { status, body } = await shop("POST", "/charges", { amount });
    assert.equal(status, 201, JSON.stringify(body));
    assert.equal(body.contract, POS_CONTRACT, "the charge did not use the contract");
    return body;
  };
  const see = async (id: string) => (await shop("GET", `/charges/${id}`)).body;

  // ── First purchase with an email: the customer starts with nothing ──
  const customer = await service.user("customer");
  const sale = await sell("2.50");
  let t = Date.now();
  const first = await payWithEmail(customer, emailKey, sale.id);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual([first.body.status, first.steps], ["PAID", ["SETUP", "PAY"]]);
  const paid = await see(sale.id);
  assert.deepEqual(
    [paid.state, paid.received, paid.payments.length, paid.payments[0].payer],
    ["PAID", "2.5000000", 1, emailKey.publicKey()],
  );
  assert.deepEqual(await usdc([shopKey, supplier, savings, emailKey]), [
    "1.5000000",
    "0.7440000",
    "0.2480000",
    "2.5000000",
  ]);
  ok(`first purchase with an email, split by the contract (${Date.now() - t} ms)`, paid.payments[0].explorerUrl);
  const onNetwork = await horizon.transactions().transaction(paid.payments[0].txHash).call();
  assert.equal(onNetwork.memo_type, "none");
  assert.equal((await balances(emailKey)).xlm, 0);
  ok(`no memo, and the customer has 0 XLM (network fee: ${Number(onNetwork.fee_charged) / 1e7} XLM)`);

  // ── Second purchase: a single signature ──
  const again = await sell("0.50");
  t = Date.now();
  const second = await payWithEmail(customer, emailKey, again.id);
  assert.deepEqual([second.body.status, second.steps], ["PAID", ["PAY"]], JSON.stringify(second));
  ok(`second purchase with one signature (${Date.now() - t} ms)`);

  // ── External wallet, also without XLM ──
  const byWallet = await sell("1");
  const payer = { address: walletKey.publicKey() };
  const build = (id: string) => page("POST", `${id}/transaction`, payer);
  const submit = (id: string, signed: object) => page("POST", `${id}/submit`, signed);
  const [one, other] = [await build(byWallet.id), await sell("0.01").then((c) => build(c.id))];
  assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.equal((await submit(byWallet.id, signXdr(other.body.xdr, walletKey))).status, 422);
  assert.equal((await submit(byWallet.id, signXdr(one.body.xdr, supplier))).status, 422);
  assert.equal((await see(byWallet.id)).state, "PENDING");
  ok("rejects the payment of a cheaper charge and a signature from someone else");
  const signed = signXdr(one.body.xdr, walletKey);
  const sent = await Promise.all([submit(byWallet.id, signed), submit(byWallet.id, signed)]);
  assert.deepEqual(sent.map((s) => s.status), [200, 200], JSON.stringify(sent));
  const walletSale = await see(byWallet.id);
  assert.deepEqual([walletSale.state, walletSale.payments.length], ["PAID", 1]);
  assert.deepEqual(await balances(walletKey), { usdc: "4.0000000", xlm: 0 });
  assert.equal((await build(byWallet.id)).status, 409);
  ok("a wallet with 0 XLM pays once, even if it is sent twice", walletSale.payments[0].explorerUrl);

  // ── The wallet sends the payment on its own and never tells us ──
  // Prepared before canceling: the money arrived, so the sale has to show as paid.
  const silent = await sell("0.40");
  const [a, b] = [await build(silent.id), await build(silent.id)];
  assert.equal((await shop("POST", `/charges/${silent.id}/cancel`)).body.state, "CANCELED");
  assert.equal((await submit(silent.id, signXdr(a.body.xdr, walletKey))).status, 410);
  const onItsOwn = parseTransaction(signXdr(a.body.xdr, walletKey).signedXdr);
  await horizon.submitTransaction(sponsorFee(onItsOwn, platform));
  let found = await see(silent.id);
  for (let i = 0; found.state !== "PAID" && i < 10; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    found = await see(silent.id);
  }
  assert.deepEqual([found.state, found.received, found.payments.length], ["PAID", "0.4000000", 1]);
  ok("finds on the network a payment nobody reported", found.payments[0].explorerUrl);

  // ── Paying twice, straight to the network and skipping our service ──
  const next = await horizon.loadAccount(walletKey.publicKey());
  const { operations } = parseTransaction(b.body.xdr);
  const op = operations[0]!;
  assert.ok(op.type === "invokeHostFunction");
  const twice = new TransactionBuilder(next, { fee: "100", networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth: op.auth }))
    .setSorobanData(parseTransaction(b.body.xdr).toEnvelope().value.tx.ext.value as never)
    .setTimeout(60)
    .build();
  twice.sign(walletKey);
  const answer = await sorobanRpc.simulateTransaction(twice);
  // 104: AlreadyPaid in contracts/latamlink-pos.
  assert.match("error" in answer ? answer.error : "accepted", /Error\(Contract, #104\)/);
  const forced = await submitToNetwork(sponsorFee(twice, platform));
  assert.equal(forced.estado, "rechazada");
  assert.equal((await balances(walletKey)).usdc, "3.6000000");
  ok("the contract itself rejects a second payment");

  // ── Manual split: the customer pays the shop and the shop splits later ──
  assert.equal((await shop("POST", "/splits", { splits, mode: "MANUAL" })).status, 200);
  const before = Number((await balances(shopKey)).usdc);
  const manual = await sell("1");
  const p = await build(manual.id);
  assert.equal((await submit(manual.id, signXdr(p.body.xdr, walletKey))).body.status, "PAID");
  assert.equal(Number((await balances(shopKey)).usdc).toFixed(7), (before + 1).toFixed(7));
  const { pending } = (await shop("GET", "/distributions")).body;
  assert.deepEqual([pending.charges, pending.total], [1, "0.4000000"]);
  ok("with a manual split the shop gets everything and splits it later");
  console.log("\nALL OK");
} finally {
  service.close();
  await prisma.$disconnect();
}
