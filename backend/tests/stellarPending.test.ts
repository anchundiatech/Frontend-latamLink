import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { Account, Keypair } from "@stellar/stellar-sdk";
import { type CobroPendiente, agrupar } from "../src/stellar/pending.js";
import { splitsSchema } from "../src/stellar/routes.js";
import { repartir } from "../src/stellar/splits.js";
import { buildDistribution } from "../src/stellar/transactions.js";

const [comercio, proveedor, ahorro, plataforma] = Array.from({ length: 4 }, () =>
  Keypair.random().publicKey(),
) as [string, string, string, string];

function cobro(id: string, monto: bigint, porcentajes: [string, number][]): CobroPendiente {
  const destinos = porcentajes.map(([address, percentage]) => ({
    label: address.slice(0, 4),
    address,
    percentage,
  }));
  const { envios, comision } = repartir(monto, destinos, comercio, 80);
  return { id, comision, envios: envios.filter((e) => e.address !== comercio) };
}

describe("stellar — reparto manual", () => {
  const a = cobro("a", 100_000_000n, [[comercio, 60], [proveedor, 30], [ahorro, 10]]);
  // El comerciante cambió los porcentajes entre un cobro y otro.
  const b = cobro("b", 50_000_000n, [[comercio, 50], [proveedor, 50]]);

  it("junta los cobros en un envío por cuenta, cada uno con su porcentaje", () => {
    const r = agrupar([a, b]);
    assert.deepEqual(r.cobros, ["a", "b"]);
    assert.deepEqual(
      r.envios.map((e) => [e.address, e.amount]),
      [[proveedor, 29_760_000n + 24_800_000n], [ahorro, 9_920_000n]],
    );
    // 40 % de 10 + 50 % de 5: lo que sale es lo que les toca a los demás.
    assert.equal(r.total, 65_000_000n);
  });

  it("deja para la próxima lo que no entra, sin partir un cobro", () => {
    assert.deepEqual(agrupar([b, a], 1).cobros, ["b"]);
    assert.deepEqual(agrupar([a, b], 1), { cobros: [], envios: [], comision: 0n, total: 0n });
  });

  it("arma un pago por cuenta más la comisión", () => {
    const { envios, comision } = agrupar([a, b]);
    const tx = buildDistribution(new Account(comercio, "1"), {
      envios,
      comision,
      platform: plataforma,
      memo: "LL-1",
    });
    assert.equal(tx.source, comercio);
    assert.deepEqual(
      tx.operations.map((o) => (o.type === "payment" ? [o.destination, o.amount] : o.type)),
      [
        [proveedor, "5.4560000"],
        [ahorro, "0.9920000"],
        [plataforma, "0.0520000"],
      ],
    );
  });

  it("acepta solo los dos modos, y ninguno para no cambiarlo", () => {
    const ok = (mode?: string) => splitsSchema.safeParse({ splits: [], mode }).success;
    assert.deepEqual([ok("MANUAL"), ok("AUTOMATIC"), ok(), ok("OTRO")], [true, true, true, false]);
  });
});
