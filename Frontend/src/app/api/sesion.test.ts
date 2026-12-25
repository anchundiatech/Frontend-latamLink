// @vitest-environment node
import { SignJWT, exportJWK, generateKeyPair } from "jose"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const cadena = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_PRIVY_APP_ID = "app-test"
  process.env.NEXT_PUBLIC_ADMIN_EMAILS = "admin@latam.test"
  process.env.RELAYER_ADMIN_API_KEY = "operador"
  process.env.API_KEY = "catalogo"
  process.env.NEXT_PUBLIC_PAYMENT_NETWORK = "solana"
  return { fetchMerchantAccount: vi.fn() }
})
vi.mock("@/lib/anchor/client", () => cadena)

import * as merchants from "./merchants/route"
import * as comisiones from "./merchants/[address]/config/route"
import * as payments from "./payments/route"
import * as confirmar from "./payments/confirm/route"
import * as armar from "./payouts/build/route"
import * as enviar from "./payouts/submit/route"
import { getTreasuryStatus } from "@/lib/actions/treasuryStatus"

const ANA = "A".repeat(40)
const BETO = "B".repeat(40)
const PDA_ANA = "So11111111111111111111111111111111111111112"
const PDA_BETO = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
const PDA_SUELTA = "D".repeat(40)
const MINT = "M".repeat(40)

const comercios = [
  { id: "db-ana", pdaAddress: PDA_ANA, dueño: ANA },
  { id: "db-beto", pdaAddress: PDA_BETO, dueño: BETO },
]

let par: Awaited<ReturnType<typeof generateKeyPair>>
let jwks: unknown
/** Lo que llegó al relayer y al catálogo, sin contar las consultas de dueño. */
let efectos: { ruta: string; cuerpo: Record<string, unknown> | undefined }[]

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status })

beforeAll(async () => {
  par = await generateKeyPair("ES256")
  jwks = { keys: [{ ...(await exportJWK(par.publicKey)), alg: "ES256" }] }
})

beforeEach(() => {
  efectos = []
  vi.spyOn(console, "warn").mockImplementation(() => {})
  cadena.fetchMerchantAccount.mockResolvedValue({ feeBps: 50, posFeeBps: 30 })
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const { pathname, host } = new URL(String(url))
    if (host === "auth.privy.io") return json(jwks)
    const [, , , tipo, valor] = pathname.split("/")
    if (tipo === "owner") {
      const suyos = comercios.filter((c) => c.dueño === valor)
      return suyos.length ? json({ data: { id: valor, merchants: suyos } }) : json({}, 404)
    }
    if (tipo === "pda") {
      const c = comercios.find((x) => x.pdaAddress === valor)
      return c ? json({ data: c }) : json({}, 404)
    }
    efectos.push({
      ruta: pathname,
      cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    return json({ data: { id: "x" }, merchant: PDA_ANA, merchantId: "1", signature: "firma" })
  })
})
afterEach(() => vi.unstubAllGlobals())

const cuentas = (wallet: string, email: string) =>
  JSON.stringify([
    { type: "google_oauth", email },
    { type: "wallet", chain_type: "solana", wallet_client_type: "privy", address: wallet },
  ])

function token(
  linked_accounts: string | undefined,
  { aud = "app-test", clave = par.privateKey, exp = "1h" } = {}
) {
  return new SignJWT(linked_accounts === undefined ? {} : { linked_accounts })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject("did:privy:x")
    .setIssuer("privy.io")
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(clave)
}
const deAna = () => token(cuentas(ANA, "ana@latam.test"))
const deBeto = () => token(cuentas(BETO, "beto@latam.test"))
const deAdmin = () => token(cuentas("Z".repeat(40), "Admin@latam.test"))

const pedido = (sesion: string | null, cuerpo?: unknown, query = "") =>
  new Request(`http://localhost/api${query}`, {
    method: cuerpo ? "POST" : "GET",
    headers: sesion ? { "privy-id-token": sesion } : {},
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  })

const reparto = { destinations: [ANA], percentages: [100], minPaymentAmount: "1" }
const alta = { ...reparto, name: "Café", posTerminalId: "T1", paymentTokenMint: MINT, ownerPubkey: ANA }
const retiro = { ownerPubkey: ANA, merchantPda: PDA_ANA, mint: MINT, destination: BETO, amount: "1", decimals: 6 }
const cobro = { reference: "R".repeat(40), merchantPda: PDA_ANA, ownerPubkey: ANA, mint: MINT }
const en = (address: string) => ({ params: Promise.resolve({ address }) })

const rutas: [string, (sesion: string | null) => Promise<Response>, boolean][] = [
  ["alta de comercio", (s) => merchants.POST(pedido(s, alta), {}), true],
  ["consulta de comercio", (s) => merchants.GET(pedido(s, undefined, `?owner=${ANA}`), {}), true],
  ["cambio de reparto", (s) => comisiones.PATCH(pedido(s, reparto), en(PDA_ANA)), true],
  ["historial de cobros", (s) => payments.GET(pedido(s, undefined, "?merchantId=db-ana"), {}), true],
  ["registro de un cobro", (s) => confirmar.POST(pedido(s, cobro), {}), true],
  ["armado de un retiro", (s) => armar.POST(pedido(s, retiro), {}), true],
  // Sin control de dueño: el relayer exige la firma de la cuenta de origen.
  ["envío de un retiro", (s) => enviar.POST(pedido(s, { transaction: "tx" }), {}), false],
]

describe.each(rutas)("%s", (_nombre, llamar, tieneDueño) => {
  it("sin sesión responde 401 y no hace nada", async () => {
    expect((await llamar(null)).status).toBe(401)
    expect(efectos).toEqual([])
  })

  it("el dueño puede", async () => {
    expect((await llamar(await deAna())).status).toBe(200)
  })

  it.runIf(tieneDueño)("otro usuario recibe 403 y no hace nada", async () => {
    expect((await llamar(await deBeto())).status).toBe(403)
    expect(efectos).toEqual([])
  })
})

describe("tokens que no sirven", () => {
  it("rechaza otra app, otra firma, uno vencido y uno sin cuentas", async () => {
    const ajena = (await generateKeyPair("ES256")).privateKey
    const lista = cuentas(ANA, "ana@latam.test")
    for (const malo of [
      "cualquier-cosa",
      await token(lista, { aud: "otra-app" }),
      await token(lista, { clave: ajena }),
      await token(lista, { exp: "-1h" }),
      await token(undefined),
      await token('{"type":"wallet"}'),
    ]) {
      expect((await merchants.POST(pedido(malo, alta), {})).status).toBe(401)
    }
    expect(efectos).toEqual([])
  })
})

describe("comisiones", () => {
  const cambio = { ...reparto, feeBps: 0, posFeeBps: 0 }
  const enviado = () => efectos.find((e) => e.ruta.endsWith("/config"))?.cuerpo

  it("el alta usa las de la plataforma aunque el navegador mande otras", async () => {
    await merchants.POST(pedido(await deAna(), { ...alta, feeBps: 0, posFeeBps: 0 }), {})
    expect(efectos[0]).toMatchObject({ ruta: "/merchants", cuerpo: { feeBps: 50, posFeeBps: 30 } })
  })

  it("el dueño no puede bajarlas: se conservan las de la red", async () => {
    cadena.fetchMerchantAccount.mockResolvedValue({ feeBps: 70, posFeeBps: 20 })
    const res = await comisiones.PATCH(pedido(await deAna(), cambio), en(PDA_ANA))
    expect(res.status).toBe(200)
    expect(enviado()).toMatchObject({ feeBps: 70, posFeeBps: 20 })
  })

  it("si no se puede leer la red, no guarda nada", async () => {
    cadena.fetchMerchantAccount.mockResolvedValue(null)
    const res = await comisiones.PATCH(pedido(await deAna(), cambio), en(PDA_ANA))
    expect(res.status).toBe(503)
    expect(efectos).toEqual([])
  })

  it("un admin sí las cambia, en cualquier comercio", async () => {
    const res = await comisiones.PATCH(pedido(await deAdmin(), cambio), en(PDA_BETO))
    expect(res.status).toBe(200)
    expect(enviado()).toMatchObject({ feeBps: 0, posFeeBps: 0 })
  })
})

describe("retiros", () => {
  it("no se puede usar el comercio de otro para pagar menos comisión", async () => {
    const res = await armar.POST(pedido(await deAna(), { ...retiro, merchantPda: PDA_BETO }), {})
    expect(res.status).toBe(403)
  })

  it("un comercio que no llegó a la base no bloquea el retiro", async () => {
    const res = await armar.POST(pedido(await deAna(), { ...retiro, merchantPda: PDA_SUELTA }), {})
    expect(res.status).toBe(200)
  })
})

it("la tesorería solo se muestra a un admin", async () => {
  process.env.TREASURY_SECRET_KEY = "[]"
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  await getTreasuryStatus(null)
  await getTreasuryStatus(await deAna())
  expect(error).not.toHaveBeenCalled()
  // Con un admin sí llega a leer la clave, que acá es inválida.
  await getTreasuryStatus(await deAdmin())
  expect(error).toHaveBeenCalled()
  delete process.env.TREASURY_SECRET_KEY
})

it("cobrando en Stellar, las rutas de Solana no existen", async () => {
  vi.resetModules()
  vi.stubEnv("NEXT_PUBLIC_PAYMENT_NETWORK", "stellar")
  const [m, p, c] = await Promise.all([
    import("./merchants/route"),
    import("./pay/route"),
    import("./config/route"),
  ])
  expect((await m.POST(pedido(await deAna(), alta), {})).status).toBe(404)
  expect((await p.POST(pedido(null, { account: ANA }))).status).toBe(404)
  expect((await c.GET()).status).toBe(404)
  expect(efectos).toEqual([])
  vi.unstubAllEnvs()
})
