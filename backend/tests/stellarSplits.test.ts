import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  Account,
  Asset,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { formatAmount } from "../src/stellar/amounts.js";
import { USDC } from "../src/stellar/config.js";
import { splitsSchema } from "../src/stellar/routes.js";
import { repartir } from "../src/stellar/splits.js";
import {
  type PagoRepartido,
  buildSplitPayment,
  esPagoRepartido,
  parseTransaction,
} from "../src/stellar/transactions.js";

const [comercio, proveedor, ahorro, plataforma, cliente, intruso] = Array.from({ length: 6 }, () =>
  Keypair.random().publicKey(),
) as [string, string, string, string, string, string];
const destinos = [
  { label: "Negocio", address: comercio, percentage: 60 },
  { label: "Proveedor", address: proveedor, percentage: 30 },
  { label: "Ahorro", address: ahorro, percentage: 10 },
];

describe("stellar — reparto", () => {
  it("no crea ni pierde dinero, sea cual sea el redondeo", () => {
    const tercios = [33, 33, 34].map((percentage, i) => ({ ...destinos[i]!, percentage }));
    for (const lista of [destinos, tercios]) {
      for (const monto of [1n, 7n, 100n, 99_999n, 100_000_001n]) {
        const { envios, comision } = repartir(monto, lista, comercio, 80);
        assert.equal(envios.reduce((t, e) => t + e.amount, 0n) + comision, monto);
      }
    }
  });

  it("cobra comisión solo sobre lo que va a terceros", () => {
    const { envios, comision } = repartir(100_000_000n, destinos, comercio, 80);
    assert.deepEqual(
      envios.map((e) => formatAmount(e.amount)),
      ["6.0000000", "2.9760000", "0.9920000"],
    );
    assert.equal(formatAmount(comision), "0.0320000");
  });

  it("valida la configuración", () => {
    const ok = (splits: unknown) => splitsSchema.safeParse({ splits }).success;
    assert.ok(ok(destinos));
    assert.ok(ok([]), "vacío desactiva el reparto");
    assert.ok(!ok(destinos.slice(0, 2)), "suma 90");
    assert.ok(!ok([destinos[0], { ...destinos[0], percentage: 40 }]), "cuenta repetida");
    assert.ok(!ok([{ ...destinos[0], percentage: 100.5 }]));
    assert.ok(!ok([{ ...destinos[0], percentage: 100, address: "0xabc" }]));
  });
});

describe("stellar — verificación del pago firmado", () => {
  const { envios, comision } = repartir(100_000_000n, destinos, comercio, 80);
  const pago: PagoRepartido = { envios, comision, platform: plataforma, memo: "LL-1" };
  const cuenta = () => new Account(cliente, "41");

  /** La misma transacción, pero con algo cambiado. */
  function alterada(cambio: {
    pago?: Partial<PagoRepartido>;
    vence?: number;
    fee?: string;
    asset?: Asset;
    extra?: boolean;
  }) {
    const p = { ...pago, ...cambio.pago };
    const tx = new TransactionBuilder(cuenta(), {
      fee: cambio.fee ?? "100",
      networkPassphrase: Networks.TESTNET,
    });
    for (const e of [...p.envios, { address: p.platform, amount: p.comision }]) {
      tx.addOperation(
        Operation.payment({
          destination: e.address,
          asset: cambio.asset ?? USDC,
          amount: formatAmount(e.amount),
        }),
      );
    }
    if (cambio.extra) tx.addOperation(Operation.bumpSequence({ bumpTo: "99" }));
    return tx.addMemo(Memo.text(p.memo)).setTimeout(cambio.vence ?? 300).build();
  }

  it("acepta el pago armado por el servidor, también después de viajar como XDR", () => {
    const tx = buildSplitPayment(cuenta(), pago);
    assert.equal(tx.operations.length, 4);
    assert.ok(esPagoRepartido(parseTransaction(tx.toXDR()), pago));
  });

  it("acepta que la wallet suba la comisión de red", () => {
    assert.ok(esPagoRepartido(alterada({ fee: "5000" }), pago));
  });

  it("rechaza cualquier cambio en el reparto", () => {
    const [primero, ...resto] = pago.envios as [(typeof envios)[0], ...typeof envios];
    const casos = {
      "monto menor": { pago: { envios: [{ ...primero, amount: 1n }, ...resto] } },
      "otro destino": { pago: { envios: [{ ...primero, address: intruso }, ...resto] } },
      "falta un destino": { pago: { envios: resto } },
      "otro orden": { pago: { envios: [...resto, primero] } },
      "sin comisión": { pago: { comision: 1n } },
      "memo de otro cobro": { pago: { memo: "LL-2" } },
      "USDC falso": { asset: new Asset("USDC", intruso) },
      "operación de más": { extra: true },
      "vence demasiado lejos": { vence: 3600 },
    };
    for (const [nombre, cambio] of Object.entries(casos)) {
      assert.ok(!esPagoRepartido(alterada(cambio), pago), nombre);
    }
    assert.ok(esPagoRepartido(alterada({}), pago), "sin cambios se acepta");
  });
});
