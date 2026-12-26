import "server-only"
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose"
import { NextResponse } from "next/server"
import { config, esStellar } from "@/lib/config"
import { CatalogError, getMerchantByPda, getMerchantsByOwner, type CatalogMerchant } from "./catalog"

/** Quién hace la petición, según Privy y nunca según lo que diga el cuerpo. */
export interface Sesion {
  /** Cuentas de Solana del usuario. */
  wallets: string[]
  esAdmin: boolean
}

export class SesionError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = "SesionError"
  }
}

const correosAdmin = () =>
  (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)

let claves: JWTVerifyGetKey | undefined
const clavesDePrivy = () =>
  (claves ??= createRemoteJWKSet(
    new URL(`https://auth.privy.io/api/v1/apps/${encodeURIComponent(config.privyAppId)}/jwks.json`)
  ))

interface CuentaVinculada {
  type?: string
  address?: string
  email?: string
  chain_type?: string
}

/**
 * Verifica el token de identidad de Privy. Se usa ese y no el de acceso porque
 * trae las cuentas vinculadas: con ellas se sabe de quién es cada comercio.
 * Hay que activarlo en el panel de Privy; sin él, todo responde 401.
 */
export async function verificarSesion(token: string | null): Promise<Sesion> {
  if (!config.privyAppId) {
    throw new SesionError("Service disabled: NEXT_PUBLIC_PRIVY_APP_ID is not set", 503)
  }
  if (!token) throw new SesionError("You need to sign in", 401)

  let cuentas: CuentaVinculada[]
  try {
    const { payload } = await jwtVerify(token, clavesDePrivy(), {
      issuer: "privy.io",
      audience: config.privyAppId,
      algorithms: ["ES256"],
      requiredClaims: ["sub", "exp", "linked_accounts"],
    })
    cuentas = JSON.parse(payload.linked_accounts as string) as CuentaVinculada[]
    if (!Array.isArray(cuentas)) throw new Error("linked_accounts is not a list")
  } catch (error) {
    console.warn("[api] session rejected:", (error as Error).message)
    throw new SesionError("Your session is invalid or has expired", 401)
  }

  const correos = cuentas
    .map((c) => (c.type === "email" ? c.address : c.type === "google_oauth" ? c.email : undefined))
    .filter((c): c is string => Boolean(c))
    .map((c) => c.toLowerCase())
  const admins = correosAdmin()

  return {
    wallets: cuentas
      .filter((c) => c.type === "wallet" && c.chain_type === "solana" && c.address)
      .map((c) => c.address!),
    esAdmin: correos.some((c) => admins.includes(c)),
  }
}

export function exigirWalletPropia(sesion: Sesion, wallet: string) {
  if (!sesion.wallets.includes(wallet)) {
    throw new SesionError("That account does not belong to your session", 403)
  }
}

async function buscarPropio(
  sesion: Sesion,
  esEste: (m: CatalogMerchant) => boolean
): Promise<CatalogMerchant | undefined> {
  for (const wallet of sesion.wallets) {
    try {
      const propio = (await getMerchantsByOwner(wallet)).merchants.find(esEste)
      if (propio) return propio
    } catch (error) {
      if (!(error instanceof CatalogError) || error.status !== 404) throw error
    }
  }
}

export async function exigirComercioPropio(
  sesion: Sesion,
  esEste: (m: CatalogMerchant) => boolean
): Promise<void> {
  if (!(await buscarPropio(sesion, esEste))) {
    throw new SesionError("That business does not belong to your session", 403)
  }
}

/**
 * Como `exigirComercioPropio`, pero deja pasar un comercio que no está en la
 * base. El alta puede quedar solo on-chain si la base falla, y eso no puede
 * impedirle a nadie retirar su dinero.
 */
export async function exigirComercioNoAjeno(sesion: Sesion, pda: string): Promise<void> {
  if (await buscarPropio(sesion, (m) => m.pdaAddress === pda)) return
  try {
    await getMerchantByPda(pda)
  } catch (error) {
    if (error instanceof CatalogError && error.status === 404) return
    throw error
  }
  throw new SesionError("That business does not belong to your session", 403)
}

const responderError = (error: unknown) => {
  if (error instanceof SesionError || error instanceof CatalogError) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }
  throw error
}

/**
 * Rutas del circuito de Solana. Cuando la app cobra en Stellar no se usan, así
 * que no existen: menos superficie expuesta.
 */
export function soloSolana<A extends unknown[]>(ruta: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> =>
    esStellar ? NextResponse.json({ error: "Not available" }, { status: 404 }) : ruta(...args)
}

/** Ruta de Solana que además exige sesión. */
export function conSesion<C = unknown>(
  ruta: (request: Request, sesion: Sesion, contexto: C) => Promise<Response>
) {
  return soloSolana(async (request: Request, contexto: C) => {
    try {
      const sesion = await verificarSesion(request.headers.get("privy-id-token"))
      return await ruta(request, sesion, contexto)
    } catch (error) {
      return responderError(error)
    }
  })
}
