// Recorrido completo por HTTP contra testnet: activar, cobrar y retirar, más
// los abusos que tiene que rechazar. Necesita DATABASE_URL y haber corrido
// setup:stellar. La sesión se firma con una clave de prueba: no usa Privy.
import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Asset, Keypair, Memo, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { SignJWT, generateKeyPair } from "jose";
import { prisma } from "../src/lib/prisma.js";
import { requireSession } from "../src/stellar/auth.js";
import { NETWORK_PASSPHRASE, USDC, horizon } from "../src/stellar/config.js";
import { createStellarApp } from "../src/stellarServer.js";

const { publicKey, privateKey } = await generateKeyPair("ES256");
const server = createServer(createStellarApp(requireSession("e2e", async () => publicKey)));
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/stellar`;

const corrida = Date.now();
async function usuario(nombre: string) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(`did:privy:e2e-${corrida}-${nombre}`)
    .setIssuer("privy.io")
    .setAudience("e2e")
    .setExpirationTime("10m")
    .sign(privateKey);
  return async (metodo: "GET" | "POST", ruta: string, body?: unknown) => {
    const res = await fetch(base + ruta, {
      method: metodo,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json()) as any };
  };
}
const firma = (k: Keypair, hash: string) => ({
  signature: Buffer.from(k.sign(Buffer.from(hash.slice(2), "hex"))).toString("hex"),
});
const ok = (paso: string, extra = "") => console.log(`✓ ${paso} ${extra}`);

const ana = await usuario("ana");
const beto = await usuario("beto");
const claveAna = Keypair.random();
const claveBeto = Keypair.random();
const cliente = Keypair.random();

async function txCliente(
  ops: Parameters<TransactionBuilder["addOperation"]>[0][],
  memo?: string,
  firmantes: Keypair[] = [],
) {
  const b = new TransactionBuilder(await horizon.loadAccount(cliente.publicKey()), {
    fee: "10000",
    networkPassphrase: NETWORK_PASSPHRASE,
  });
  ops.forEach((o) => b.addOperation(o));
  if (memo) b.addMemo(Memo.text(memo));
  const tx = b.setTimeout(60).build();
  tx.sign(cliente, ...firmantes);
  await horizon.submitTransaction(tx);
}
const pagar = (destination: string, amount: string, memo: string, asset = USDC) =>
  txCliente([Operation.payment({ destination, amount, asset })], memo);

try {
  const prepararCliente = (async () => {
    const r = await fetch(`https://friendbot.stellar.org?addr=${cliente.publicKey()}`);
    if (!r.ok) throw new Error(`Friendbot respondió ${r.status}`);
    await txCliente([
      Operation.changeTrust({ asset: USDC }),
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: "2000",
        destination: cliente.publicKey(),
        destAsset: USDC,
        destAmount: "4",
      }),
    ]);
  })();

  // ── Activación ──
  assert.equal((await ana("GET", "/me")).body.status, "NEW");
  assert.equal((await ana("POST", "/charges", { amount: "1" })).status, 409);
  const alta = await ana("POST", "/activation", { address: claveAna.publicKey(), name: "Café Ana" });
  assert.equal(alta.status, 201, JSON.stringify(alta.body));
  const ruta = `/intents/${alta.body.id}/submit`;
  assert.equal((await ana("POST", ruta, firma(claveBeto, alta.body.hashToSign))).status, 422);
  assert.equal((await beto("POST", ruta, firma(claveAna, alta.body.hashToSign))).status, 404);
  ok("rechaza la firma de otra clave y al usuario ajeno");
  const activada = await ana("POST", ruta, firma(claveAna, alta.body.hashToSign));
  assert.equal(activada.body.status, "CONFIRMED", JSON.stringify(activada.body));
  const xlm = (await horizon.loadAccount(claveAna.publicKey())).balances.find(
    (b) => b.asset_type === "native",
  );
  assert.equal(Number(xlm?.balance), 0);
  ok("comercio activado con 0 XLM", activada.body.explorerUrl);

  // ── Propiedad de una cuenta existente ──
  const robo = await beto("POST", "/activation", { address: claveAna.publicKey(), name: "Beto" });
  assert.equal(robo.body.kind, "OWNERSHIP");
  const roboRuta = `/intents/${robo.body.id}/submit`;
  assert.equal((await beto("POST", roboRuta, firma(claveBeto, robo.body.hashToSign))).status, 422);
  const dosDueños = await beto("POST", roboRuta, firma(claveAna, robo.body.hashToSign));
  assert.equal(dosDueños.body.status, "FAILED");
  assert.equal((await beto("GET", "/me")).body.status, "INACTIVE");
  ok("nadie se queda con la cuenta de otro");

  await prepararCliente;

  // ── Cobro ──
  const cobro = (await ana("POST", "/charges", { amount: "2", concept: "Café" })).body;
  const ver = () => ana("GET", `/charges/${cobro.id}`).then((r) => r.body);
  assert.equal((await ver()).status, "PENDING");
  assert.equal((await beto("GET", `/charges/${cobro.id}`)).status, 404);
  const qr = new URLSearchParams(cobro.uri.split("?")[1]);
  await pagar(qr.get("destination")!, "0.5", qr.get("memo")!);
  await pagar(qr.get("destination")!, "0.1", "OTRO-MEMO");
  const parcial = await ver();
  assert.deepEqual([parcial.status, parcial.received], ["UNDERPAID", "0.5000000"]);
  const resto = new URLSearchParams(parcial.uri.split("?")[1]);
  assert.equal(resto.get("amount"), "1.5000000");
  ok("detecta un pago incompleto, ignora el de otro memo y el QR pide el resto");
  await pagar(resto.get("destination")!, resto.get("amount")!, resto.get("memo")!);
  const [p1, p2] = await Promise.all([ver(), ver()]);
  for (const p of [p1, p2]) assert.deepEqual([p.status, p.received], ["PAID", "2.0000000"]);
  assert.equal((await ver()).payments.length, 2);
  ok("cobro completado sin contar dos veces", p1.payments.at(-1).explorerUrl);

  // ── Retiro ──
  const destino = cliente.publicKey();
  assert.equal((await ana("POST", "/payouts", { destination: destino, amount: "50" })).status, 422);
  const sinUsdc = Keypair.random().publicKey();
  assert.equal((await ana("POST", "/payouts", { destination: sinUsdc, amount: "1" })).status, 422);
  ok("rechaza retiros sin saldo o a cuentas que no reciben USDC");
  const [r1, r2] = await Promise.all([
    ana("POST", "/payouts", { destination: destino, amount: "2" }),
    ana("POST", "/payouts", { destination: destino, amount: "2" }),
  ]);
  const enviar = (r: typeof r1) =>
    ana("POST", `/intents/${r.body.id}/submit`, firma(claveAna, r.body.hashToSign));
  const [e1, e1bis] = await Promise.all([enviar(r1), enviar(r1)]);
  assert.ok([e1.body.status, e1bis.body.status].includes("CONFIRMED"), JSON.stringify([e1.body, e1bis.body]));
  const final = (await ana("GET", `/intents/${r1.body.id}`)).body;
  assert.deepEqual([final.status, final.amount, final.fee], ["CONFIRMED", "1.9840000", "0.0160000"]);
  ok("retiro con la red pagada por la plataforma", final.explorerUrl);
  // Mismo retiro armado en el mismo segundo: la transacción es idéntica y la red
  // responde "exitosa" las dos veces. Se fuerza para no depender del reloj.
  const { xdr } = await prisma.stellarIntent.findUniqueOrThrow({ where: { id: r1.body.id } });
  await prisma.stellarIntent.update({ where: { id: r2.body.id }, data: { xdr } });
  r2.body.hashToSign = r1.body.hashToSign;
  const repetido = (await enviar(r2)).body;
  assert.deepEqual([repetido.status, repetido.txHash], ["FAILED", null]);
  assert.equal((await ana("GET", "/me")).body.balance, "0.1000000");
  ok("un doble envío no retira dos veces");
  assert.equal((await ana("GET", "/payouts")).body.length, 2);
  assert.equal((await ana("GET", "/charges")).body.length, 1);

  // ── Reparto: 60 % al comercio, 30 % y 10 % a otras dos cuentas ──
  const [proveedor, ahorro] = [Keypair.random(), Keypair.random()];
  const reparto = [
    { label: "Negocio", address: claveAna.publicKey(), percentage: 60 },
    { label: "Proveedor", address: proveedor.publicKey(), percentage: 30 },
    { label: "Ahorro", address: ahorro.publicKey(), percentage: 10 },
  ];
  assert.equal((await ana("POST", "/splits", { splits: reparto })).status, 422);
  ok("no guarda un destino que no puede recibir USDC");
  await txCliente(
    [proveedor, ahorro].flatMap((k) => [
      Operation.createAccount({ destination: k.publicKey(), startingBalance: "2" }),
      Operation.changeTrust({ asset: USDC, source: k.publicKey() }),
    ]),
    undefined,
    [proveedor, ahorro],
  );
  const automatico = { splits: reparto, mode: "AUTOMATIC" };
  assert.equal((await ana("POST", "/splits", automatico)).status, 200);

  const conReparto = (await ana("POST", "/charges", { amount: "1", concept: "Reparto" })).body;
  assert.equal(conReparto.uri, null);
  const publico = async (metodo: "GET" | "POST", ruta: string, body?: unknown) => {
    const res = await fetch(`${base}/checkout/${ruta}`, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json()) as any };
  };
  const alreadyPaid = (await publico("GET", cobro.id)).body;
  assert.deepEqual([alreadyPaid.status, alreadyPaid.amount], ["PAID", "2.0000000"]);
  assert.equal((await publico("GET", "missing")).status, 404);
  const visto = (await publico("GET", conReparto.id)).body;
  assert.deepEqual([visto.status, visto.amount, visto.accounts], ["PENDING", "1.0000000", 3]);
  assert.ok(!JSON.stringify(visto).includes("Proveedor"));
  ok("la página de cobro no expone el reparto del comercio");

  const armado = await publico("POST", `${conReparto.id}/transaction`, { address: destino });
  assert.equal(armado.status, 200, JSON.stringify(armado.body));
  const firmar = (xdr: string, k: Keypair) => {
    const tx = TransactionBuilder.fromXDR(xdr, NETWORK_PASSPHRASE);
    tx.sign(k);
    return { signedXdr: tx.toXDR() };
  };
  const enviarPago = (body: unknown) => publico("POST", `${conReparto.id}/submit`, body);
  const otroPago = new TransactionBuilder(await horizon.loadAccount(destino), {
    fee: "100",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      Operation.payment({ destination: claveAna.publicKey(), asset: USDC, amount: "0.01" }),
    )
    .addMemo(Memo.text(conReparto.memo))
    .setTimeout(120)
    .build();
  assert.equal((await enviarPago(firmar(otroPago.toXDR(), cliente))).status, 422);
  assert.equal((await enviarPago(firmar(armado.body.xdr, claveBeto))).status, 422);
  assert.equal((await publico("GET", conReparto.id)).body.status, "PENDING");
  ok("rechaza un pago alterado o con otra firma, y el cobro sigue disponible");

  // Dos transacciones válidas y distintas para el mismo cobro, a la vez.
  const segunda = await (async () => {
    await new Promise((r) => setTimeout(r, 1100));
    return publico("POST", `${conReparto.id}/transaction`, { address: destino });
  })();
  const intentos = await Promise.all(
    [armado, segunda].map((a) => enviarPago(firmar(a.body.xdr, cliente))),
  );
  assert.deepEqual(intentos.map((i) => i.status).sort(), [200, 409]);
  const repartido = (await ana("GET", `/charges/${conReparto.id}`)).body;
  assert.deepEqual([repartido.status, repartido.received], ["PAID", "1.0000000"]);
  assert.equal(repartido.payments.length, 1);
  const saldoDe = async (k: Keypair) =>
    (await horizon.loadAccount(k.publicKey())).balances.find((b) => "asset_code" in b)?.balance;
  assert.deepEqual(
    [await saldoDe(claveAna), await saldoDe(proveedor), await saldoDe(ahorro)],
    ["0.7000000", "0.2976000", "0.0992000"],
  );
  ok("un pago llega repartido a tres cuentas", repartido.payments[0].explorerUrl);
  ok("de dos pagos simultáneos entra uno solo");
  // Either one can win the race. Resending the winner is not an error: it returns the paid charge.
  const loser = [armado, segunda][intentos.findIndex((i) => i.status === 409)]!;
  assert.equal((await enviarPago(firmar(loser.body.xdr, cliente))).status, 409);
  assert.equal((await ana("POST", "/splits", { splits: [] })).body.length, 0);

  // ── Payment page without a split, after a partial payment from a wallet ──
  const direct = (await ana("POST", "/charges", { amount: "0.3" })).body;
  assert.ok(direct.uri);
  await pagar(direct.address, "0.1", direct.memo);
  assert.equal((await ana("GET", `/charges/${direct.id}`)).body.status, "UNDERPAID");
  const rest = (await publico("GET", direct.id)).body;
  assert.deepEqual([rest.status, rest.amount, rest.accounts], ["PENDING", "0.2000000", 1]);
  assert.equal(
    (await publico("POST", `${direct.id}/transaction`, { address: claveAna.publicKey() })).status,
    422,
  );
  const built = await publico("POST", `${direct.id}/transaction`, { address: destino });
  assert.equal(built.status, 200, JSON.stringify(built.body));
  const signed = firmar(built.body.xdr, cliente);
  assert.equal((await publico("POST", `${direct.id}/submit`, signed)).status, 200);
  assert.equal((await publico("POST", `${direct.id}/submit`, signed)).status, 200);
  const [d1, d2] = await Promise.all([
    ana("GET", `/charges/${direct.id}`),
    publico("GET", direct.id),
  ]);
  assert.deepEqual([d1.body.status, d1.body.received], ["PAID", "0.3000000"]);
  assert.equal(d1.body.payments.length, 2);
  assert.equal(d2.body.status, "PAID");
  ok("without a split, the page collects the rest and counts it once", d2.body.explorerUrl);

  // ── Paying with an email: the customer starts with nothing at all ──
  const customer = await usuario("customer");
  const customerKey = Keypair.random();
  assert.equal((await ana("POST", "/splits", { splits: reparto })).status, 200);
  const sale = (await ana("POST", "/charges", { amount: "1" })).body;
  const emailPath = `/checkout/${sale.id}/email-payment`;
  const payer = { address: customerKey.publicKey() };
  assert.equal((await publico("POST", `${sale.id}/email-payment`, payer)).status, 401);
  const first = await customer("POST", emailPath, payer);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const firstSubmit = `${emailPath}/${first.body.id}/submit`;
  assert.equal(
    (await customer("POST", firstSubmit, firma(claveBeto, first.body.hashToSign))).status,
    422,
  );
  const signature = firma(customerKey, first.body.hashToSign);
  assert.equal((await beto("POST", firstSubmit, signature)).status, 404);
  const [f1, f2] = await Promise.all([
    customer("POST", firstSubmit, signature),
    customer("POST", firstSubmit, signature),
  ]);
  assert.deepEqual([f1.status, f2.status], [200, 200], JSON.stringify([f1.body, f2.body]));
  const paidSale = (await ana("GET", `/charges/${sale.id}`)).body;
  assert.deepEqual([paidSale.status, paidSale.payments.length], ["PAID", 1]);
  assert.equal(await saldoDe(customerKey), "4.0000000");
  ok("email customer: account, test balance and split in one signature", paidSale.payments[0].explorerUrl);

  assert.equal((await ana("POST", "/splits", { splits: [] })).status, 200);
  const next = (await ana("POST", "/charges", { amount: "1.5" })).body;
  const second = await customer("POST", `/checkout/${next.id}/email-payment`, payer);
  assert.equal(second.status, 201, JSON.stringify(second.body));
  const done = await customer(
    "POST",
    `/checkout/${next.id}/email-payment/${second.body.id}/submit`,
    firma(customerKey, second.body.hashToSign),
  );
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const paidNext = (await ana("GET", `/charges/${next.id}`)).body;
  assert.deepEqual([paidNext.status, paidNext.received], ["PAID", "1.5000000"]);
  assert.equal(await saldoDe(customerKey), "2.5000000");
  const noXlm = (await horizon.loadAccount(customerKey.publicKey())).balances.find(
    (b) => b.asset_type === "native",
  );
  assert.equal(Number(noXlm?.balance), 0);
  ok("second purchase from the balance, still with 0 XLM", paidNext.payments[0].explorerUrl);

  const big = (await ana("POST", "/charges", { amount: "3" })).body;
  const again = await customer("POST", `/checkout/${big.id}/email-payment`, payer);
  assert.deepEqual([again.status, again.body.error], [422, "Insufficient balance: you have 2.5000000 USDC"]);
  ok("the test balance is given only once");

  // ── Canceling: the old QR must stop working ──
  const canceled = (await ana("POST", "/charges", { amount: "1" })).body;
  assert.equal(canceled.state, "PENDING");
  assert.ok(canceled.expiresInMs > 14 * 60_000);
  const prepared = await publico("POST", `${canceled.id}/transaction`, { address: destino });
  assert.equal((await beto("POST", `/charges/${canceled.id}/cancel`)).status, 404);
  assert.equal((await ana("POST", `/charges/${canceled.id}/cancel`)).body.state, "CANCELED");
  assert.equal((await publico("GET", canceled.id)).body.status, "CANCELED");
  assert.equal(
    (await publico("POST", `${canceled.id}/submit`, firmar(prepared.body.xdr, cliente))).status,
    410,
  );
  assert.equal((await customer("POST", `/checkout/${canceled.id}/email-payment`, payer)).status, 410);
  ok("a canceled charge cannot be paid, not even with a payment prepared before");
  assert.equal((await ana("POST", `/charges/${next.id}/cancel`)).body.state, "PAID");
  ok("canceling a paid charge reports the payment");

  const old = (await ana("POST", "/charges", { amount: "1" })).body;
  await prisma.stellarCharge.update({
    where: { id: old.id },
    data: { createdAt: new Date(Date.now() - 16 * 60_000) },
  });
  assert.equal((await ana("GET", `/charges/${old.id}`)).body.state, "EXPIRED");
  assert.equal((await publico("GET", old.id)).body.status, "EXPIRED");
  assert.equal((await publico("POST", `${old.id}/transaction`, { address: destino })).status, 410);
  ok("the POS and the page expire together");

  // ── Reparto manual: el comercio cobra todo y reparte después ──
  assert.equal((await ana("POST", "/splits", { splits: reparto, mode: "MANUAL" })).status, 200);
  const vender = async (amount: string, porPagina = false) => {
    const c = (await ana("POST", "/charges", { amount })).body;
    const q = new URLSearchParams(c.uri.split("?")[1]);
    if (porPagina) {
      // Paga una parte con el QR y el resto en la página de cobro.
      await pagar(q.get("destination")!, "0.1", q.get("memo")!);
      const resto = (Number(amount) - 0.1).toFixed(7);
      assert.equal((await ana("GET", `/charges/${c.id}`)).body.status, "UNDERPAID");
      assert.equal((await publico("GET", c.id)).body.amount, resto);
      const propia = { address: claveAna.publicKey() };
      assert.equal((await publico("POST", `${c.id}/transaction`, propia)).status, 422);
      const p = await publico("POST", `${c.id}/transaction`, { address: destino });
      // Un solo envío: la comisión del reparto manual no la paga el cliente.
      const { operations } = TransactionBuilder.fromXDR(p.body.xdr, NETWORK_PASSPHRASE);
      assert.equal(operations.length, 1);
      const firmado = firmar(p.body.xdr, cliente);
      const envios = await Promise.all([1, 2].map(() => publico("POST", `${c.id}/submit`, firmado)));
      assert.ok(envios.some((e) => e.body.status === "PAID"), JSON.stringify(envios));
      const final = (await ana("GET", `/charges/${c.id}`)).body;
      assert.deepEqual([final.received, final.payments.length], [`${Number(amount).toFixed(7)}`, 2]);
      ok("un cobro sin reparto automático también se paga en la página, sin contarse dos veces");
    } else await pagar(q.get("destination")!, amount, q.get("memo")!);
    assert.equal((await ana("GET", `/charges/${c.id}`)).body.status, "PAID");
  };
  await vender("1");
  // Cambiar el reparto no altera lo que ya se vendió.
  assert.equal((await ana("POST", "/splits", { splits: [] })).status, 200);
  const pendiente = async () => (await ana("GET", "/distributions")).body.pending;
  assert.deepEqual([(await pendiente()).charges, (await pendiente()).total], [1, "0.4000000"]);
  assert.equal((await ana("POST", "/splits", { splits: reparto })).status, 200);
  await vender("0.5", true);
  const porRepartir = await pendiente();
  assert.deepEqual(
    [porRepartir.charges, porRepartir.total, porRepartir.fee],
    [2, "0.6000000", "0.0048000"],
  );
  const yo = (await ana("GET", "/me")).body;
  assert.deepEqual([yo.balance, yo.available], ["4.6000000", "4.0000000"]);
  assert.equal((await ana("POST", "/payouts", { destination: destino, amount: "4.1" })).status, 422);
  ok("lo pendiente de repartir no se puede retirar");

  const viejo = (await ana("POST", "/distributions")).body;
  const [r3, r4] = await Promise.all([ana("POST", "/distributions"), ana("POST", "/distributions")]);
  const firmarReparto = (d: typeof viejo) =>
    ana("POST", `/intents/${d.id}/submit`, firma(claveAna, d.hashToSign));
  assert.equal((await firmarReparto(viejo)).body.status, "FAILED");
  const enviados = [];
  for (const d of [r3, r4]) if (d.status === 201) enviados.push((await firmarReparto(d.body)).body);
  assert.equal(enviados.filter((e) => e.status === "CONFIRMED").length, 1, JSON.stringify(enviados));
  assert.deepEqual(
    [await saldoDe(claveAna), await saldoDe(proveedor), await saldoDe(ahorro)],
    ["4.0000000", "1.0416000", "0.3472000"],
  );
  const hecho = (await ana("GET", "/distributions")).body;
  assert.deepEqual([hecho.pending.charges, hecho.history.length], [0, 1]);
  assert.equal((await ana("POST", "/distributions")).status, 409);
  ok("reparte dos ventas con una sola firma y una sola vez", hecho.history[0].explorerUrl);

  await vender("0.2");
  assert.equal((await ana("POST", "/distributions")).status, 201);
  assert.equal((await ana("POST", "/distributions/discard")).body.pending.charges, 0);
  assert.equal((await ana("GET", "/me")).body.available, "4.2000000");
  ok("el comerciante puede quedarse con lo pendiente");
  console.log("\nTODO OK");
} finally {
  server.close();
  await prisma.$disconnect();
}
