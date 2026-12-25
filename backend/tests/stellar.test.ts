import { strict as assert } from "node:assert";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { Account, Keypair, Networks } from "@stellar/stellar-sdk";
import { SignJWT, generateKeyPair } from "jose";
import { formatAmount, parseAmount, splitFee } from "../src/stellar/amounts.js";
import { requireSession } from "../src/stellar/auth.js";
import {
  type HorizonPayment,
  buildPayUri,
  matchPayment,
  newMemo,
} from "../src/stellar/charges.js";
import { USDC } from "../src/stellar/config.js";
import { activationSchema, payoutSchema, signatureSchema } from "../src/stellar/routes.js";
import {
  attachSignature,
  buildActivation,
  buildOwnershipProof,
  buildPayout,
  parseTransaction,
  sponsorFee,
} from "../src/stellar/transactions.js";
import { createStellarApp } from "../src/stellarServer.js";

const comercio = Keypair.random();
const cliente = Keypair.random();
const plataforma = Keypair.random();
const firmar = (k: Keypair, hash: Uint8Array) => Buffer.from(k.sign(Buffer.from(hash))).toString("hex");

describe("stellar — montos", () => {
  it("convierte sin perder decimales", () => {
    for (const t of ["0.0000001", "1.0000000", "900000000000.1234567"]) {
      assert.equal(formatAmount(parseAmount(t)), t);
    }
    assert.equal(parseAmount("2.5"), 25_000_000n);
  });

  it("rechaza lo que no es un monto positivo con hasta 7 decimales", () => {
    for (const t of ["0", "-1", "1e3", "1,5", "", " 1", "0.00000001", "NaN", "999999999999"]) {
      assert.throws(() => parseAmount(t), t);
    }
  });

  it("reparte la comisión sin crear ni perder dinero, con redondeo a la plataforma", () => {
    for (const monto of [1n, 99n, 10_000n, 12_345_678n]) {
      const { neto, comision } = splitFee(monto, 80);
      assert.equal(neto + comision, monto);
    }
    assert.deepEqual(splitFee(1n, 80), { neto: 0n, comision: 1n });
    assert.deepEqual(splitFee(100n, 0), { neto: 100n, comision: 0n });
  });
});

describe("stellar — cobros", () => {
  const memo = newMemo();
  const cobro = { address: comercio.publicKey(), memo };
  const pago: HorizonPayment = {
    id: "1",
    paging_token: "1",
    type: "payment",
    transaction_hash: "h",
    transaction_successful: true,
    from: cliente.publicKey(),
    to: comercio.publicKey(),
    amount: "2.0000000",
    asset_code: "USDC",
    asset_issuer: USDC.getIssuer()!,
    transaction_attr: { memo, memo_type: "text" },
  };

  it("genera memos únicos que entran en MEMO_TEXT", () => {
    assert.notEqual(newMemo(), newMemo());
    assert.ok(Buffer.byteLength(newMemo()) <= 28);
  });

  it("arma el QR SEP-7 con espacios como %20", () => {
    const uri = buildPayUri({
      destination: comercio.publicKey(),
      amount: 25_000_000n,
      memo,
      message: "Café con leche",
    });
    assert.ok(uri.startsWith("web+stellar:pay?destination=G"));
    assert.ok(!uri.includes("+con"));
    const q = new URLSearchParams(uri.split("?")[1]);
    assert.equal(q.get("amount"), "2.5000000");
    assert.equal(q.get("asset_issuer"), USDC.getIssuer());
    assert.equal(q.get("memo"), memo);
    assert.equal(q.get("msg"), "Café con leche");
    assert.equal(q.get("network_passphrase"), Networks.TESTNET);
  });

  it("reconoce un pago válido, también si la wallet convirtió otra moneda", () => {
    assert.equal(matchPayment(pago, cobro), 20_000_000n);
    assert.equal(matchPayment({ ...pago, type: "path_payment_strict_receive" }, cobro), 20_000_000n);
  });

  it("no acepta un USDC falso, otro memo, otro destino ni una transacción fallida", () => {
    const casos: Partial<HorizonPayment>[] = [
      { asset_issuer: cliente.publicKey() },
      { asset_code: undefined, asset_issuer: undefined },
      { transaction_attr: { memo: "LL-OTRO", memo_type: "text" } },
      { transaction_attr: { memo, memo_type: "hash" } },
      { transaction_attr: undefined },
      { to: cliente.publicKey() },
      { from: comercio.publicKey() },
      { transaction_successful: false },
      { type: "create_account" },
    ];
    for (const c of casos) assert.equal(matchPayment({ ...pago, ...c }, cobro), null, JSON.stringify(c));
  });
});

describe("stellar — transacciones", () => {
  const cuenta = () => new Account(plataforma.publicKey(), "10");

  it("la activación solo patrocina: no entrega XLM", () => {
    const tx = buildActivation(cuenta(), comercio.publicKey(), { createAccount: true });
    assert.deepEqual(
      tx.operations.map((o) => o.type),
      ["beginSponsoringFutureReserves", "createAccount", "changeTrust", "endSponsoringFutureReserves"],
    );
    assert.equal(Number((tx.operations[1] as { startingBalance: string }).startingBalance), 0);
  });

  it("la prueba de propiedad no se puede ejecutar en la red", () => {
    assert.equal(buildOwnershipProof(comercio.publicKey()).sequence, "0");
  });

  it("acepta la firma del dueño y rechaza la de otro o la de otra transacción", () => {
    const xdr = buildOwnershipProof(comercio.publicKey()).toXDR();
    const tx = parseTransaction(xdr);
    attachSignature(tx, comercio.publicKey(), `0x${firmar(comercio, tx.hash())}`);
    assert.equal(tx.signatures.length, 1);

    const ajena = firmar(cliente, tx.hash());
    assert.throws(() => attachSignature(parseTransaction(xdr), comercio.publicKey(), ajena));
    const deOtra = firmar(comercio, buildOwnershipProof(comercio.publicKey()).hash());
    assert.throws(() => attachSignature(parseTransaction(xdr), comercio.publicKey(), deOtra));
  });

  it("el retiro paga al destino y la comisión; la red la paga la plataforma", () => {
    const tx = buildPayout(new Account(comercio.publicKey(), "5"), {
      destination: cliente.publicKey(),
      platform: plataforma.publicKey(),
      neto: 9_920_000n,
      comision: 80_000n,
      memo: "123",
    });
    const pagos = tx.operations as unknown as { destination: string; amount: string }[];
    assert.deepEqual(
      pagos.map((p) => [p.destination, p.amount]),
      [
        [cliente.publicKey(), "0.9920000"],
        [plataforma.publicKey(), "0.0080000"],
      ],
    );
    attachSignature(tx, comercio.publicKey(), firmar(comercio, tx.hash()));
    assert.equal(sponsorFee(tx, plataforma).feeSource, plataforma.publicKey());
  });
});

describe("stellar — entrada de la API", () => {
  it("rechaza direcciones de Solana, claves secretas y firmas mal formadas", () => {
    const base = { name: "Tienda" };
    assert.ok(activationSchema.safeParse({ ...base, address: comercio.publicKey() }).success);
    for (const address of [comercio.secret(), "GSeGuv2K3meepgSHCehP5jGkRnjRZk96a9vsPSSJ7TjC", ""]) {
      assert.ok(!activationSchema.safeParse({ ...base, address }).success);
    }
    assert.ok(!signatureSchema.safeParse({ signature: "0x12" }).success);
  });

  it("mide el memo en bytes, no en caracteres", () => {
    const base = { destination: cliente.publicKey(), amount: "1" };
    assert.ok(payoutSchema.safeParse({ ...base, memo: "a".repeat(28) }).success);
    assert.ok(!payoutSchema.safeParse({ ...base, memo: "ñ".repeat(15) }).success);
  });
});

describe("stellar — sesión", () => {
  const APP = "app-de-prueba";
  let server: Server;
  let url: string;
  let claves: Awaited<ReturnType<typeof generateKeyPair>>;

  before(async () => {
    claves = await generateKeyPair("ES256");
    server = createServer(createStellarApp(requireSession(APP, async () => claves.publicKey)));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/stellar`;
  });
  after(() => server.close());

  const token = (o: { aud?: string; iss?: string; exp?: string; key?: CryptoKey } = {}) =>
    new SignJWT({})
      .setProtectedHeader({ alg: "ES256" })
      .setSubject("did:privy:1")
      .setIssuer(o.iss ?? "privy.io")
      .setAudience(o.aud ?? APP)
      .setExpirationTime(o.exp ?? "1h")
      .sign(o.key ?? (claves.privateKey as CryptoKey));

  // Un cuerpo inválido alcanza para saber si pasó la sesión: 400 sí, 401 no.
  const pedir = async (auth?: string) =>
    (
      await fetch(`${url}/charges`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(auth ? { Authorization: auth } : {}) },
        body: "{}",
      })
    ).status;

  it("deja pasar una sesión válida", async () => {
    assert.equal(await pedir(`Bearer ${await token()}`), 400);
  });

  it("rechaza sesión ausente, vencida, de otra app, de otro emisor o con otra clave", async () => {
    const otra = (await generateKeyPair("ES256")).privateKey as CryptoKey;
    assert.equal(await pedir(), 401);
    assert.equal(await pedir("Bearer basura"), 401);
    assert.equal(await pedir(`Bearer ${await token({ exp: "-1m" })}`), 401);
    assert.equal(await pedir(`Bearer ${await token({ aud: "otra-app" })}`), 401);
    assert.equal(await pedir(`Bearer ${await token({ iss: "otro" })}`), 401);
    assert.equal(await pedir(`Bearer ${await token({ key: otra })}`), 401);
  });

  it("sin App ID configurado queda cerrado", async () => {
    const s = createServer(createStellarApp(requireSession("")));
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    const res = await fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/stellar/me`);
    s.close();
    assert.equal(res.status, 503);
  });
});
