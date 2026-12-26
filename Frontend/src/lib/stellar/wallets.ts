// Wallets a customer can pay with. Freighter is an extension on a computer and an
// app on a phone; Albedo is a website and needs no install.

import { canUseFreighterApp, loadFreighterApp } from "./freighterApp"
import { CanceladoPorCliente, type WalletCliente } from "./walletTypes"

export { CanceladoPorCliente, type WalletCliente }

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

  if (!isConnected && canUseFreighterApp()) {
    // If WalletConnect is down, the customer still has the other ways to pay.
    const app = await loadFreighterApp().catch((e) => {
      console.error("Could not load WalletConnect:", e)
      return null
    })
    if (app) disponibles.push(app)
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
