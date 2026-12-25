// Wallets con las que un cliente puede pagar en la página de cobro. Freighter
// es una extensión; Albedo es web y funciona en el teléfono sin instalar nada.

export interface WalletCliente {
  id: "freighter" | "albedo"
  name: string
  /** Pide permiso y devuelve la cuenta (G...) con la que se va a pagar. */
  conectar: () => Promise<string>
  /** Devuelve el XDR firmado. Nunca lo envía a la red: lo hace el servidor. */
  firmar: (xdr: string, address: string, networkPassphrase: string) => Promise<string>
}

/** El cliente cerró o rechazó la solicitud: no es un error que explicar. */
export class CanceladoPorCliente extends Error {}

const RECHAZADO = -4

function traducir(error: { code?: number; message?: string }): Error {
  return error.code === RECHAZADO
    ? new CanceladoPorCliente()
    : new Error(error.message ?? "Wallet error")
}

/**
 * Wallets disponibles en este navegador. Se cargan antes de mostrar los botones
 * porque Albedo abre una ventana: si hubiera que esperar una descarga después
 * del toque, el navegador la bloquearía.
 */
export async function cargarWallets(): Promise<WalletCliente[]> {
  const [freighter, { default: albedo }] = await Promise.all([
    import("@stellar/freighter-api"),
    import("@albedo-link/intent"),
  ])
  const disponibles: WalletCliente[] = []

  const { isConnected } = await freighter.isConnected()
  if (isConnected) {
    disponibles.push({
      id: "freighter",
      name: "Freighter",
      conectar: async () => {
        const r = await freighter.requestAccess()
        if (r.error) throw traducir(r.error)
        return r.address
      },
      firmar: async (xdr, address, networkPassphrase) => {
        const r = await freighter.signTransaction(xdr, { address, networkPassphrase })
        if (r.error) throw traducir(r.error)
        return r.signedTxXdr
      },
    })
  }

  disponibles.push({
    id: "albedo",
    name: "Albedo",
    conectar: () =>
      albedo.publicKey({}).then(
        (r) => r.pubkey,
        (e) => Promise.reject(traducir(e))
      ),
    firmar: (xdr, pubkey, networkPassphrase) =>
      albedo.tx({ xdr, pubkey, network: networkPassphrase.startsWith("Test") ? "testnet" : "public" }).then(
        (r) => r.signed_envelope_xdr,
        (e) => Promise.reject(traducir(e))
      ),
  })
  return disponibles
}
