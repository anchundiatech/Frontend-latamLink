// Elección de wallet: el único lugar donde se decide qué dirección usar. Siempre
// se filtra por red, porque una dirección de otra red acabaría como destino de
// un cobro.

export type Red = "solana" | "stellar"

/** Lo que nos interesa de una cuenta vinculada a la sesión de Privy. */
export interface CuentaVinculada {
  type?: string
  chainType?: string
  address?: string
  walletClientType?: string
}

// Privy marca así las wallets que crea él mismo (las embebidas).
const CLIENTES_EMBEBIDOS = new Set(["privy", "privy-v2"])

export const esEmbebida = (cuenta: CuentaVinculada) =>
  CLIENTES_EMBEBIDOS.has(cuenta.walletClientType ?? "")

export function cuentasDeRed(cuentas: CuentaVinculada[], red: Red): CuentaVinculada[] {
  return cuentas.filter((c) => c.type === "wallet" && c.chainType === red && c.address)
}

/**
 * Dirección del comerciante en una red, entre sus cuentas vinculadas.
 *
 * Se prefiere la wallet **embebida**: es la que crea Privy y la que identifica
 * al comercio. Si se tomara la primera que aparezca, vincular una wallet externa
 * podría cambiarle la identidad y dejarlo sin su comercio, así que la externa
 * solo se usa como último recurso.
 */
export function elegirCuenta(cuentas: CuentaVinculada[], red: Red): string | null {
  const deLaRed = cuentasDeRed(cuentas, red)
  return (deLaRed.find(esEmbebida) ?? deLaRed[0])?.address ?? null
}
