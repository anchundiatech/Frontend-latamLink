// Wallets a customer can pay with. Freighter is an extension on a computer and an
// app on a phone; Rabet and Hana are extensions; Albedo is a website and needs no
// install.

import { canUseFreighterApp, loadFreighterApp } from "./freighterApp"
import { findInjectedWallets } from "./injectedWallets"
import { CanceladoPorCliente, type WalletCliente } from "./walletTypes"

export { CanceladoPorCliente, type WalletCliente }

const RECHAZADO = -4

function traducir(error: { code?: number; message?: string }): Error {
  return error.code === RECHAZADO
    ? new CanceladoPorCliente()
    : new Error(error.message ?? "Wallet error")
}

/** WalletConnect must not keep the other wallets waiting. */
const APP_TIMEOUT_MS = 6000

async function findFreighter(): Promise<WalletCliente | null> {
  const freighter = await import("@stellar/freighter-api")
  const { isConnected } = await freighter.isConnected()
  if (isConnected) {
    return {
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
    }
  }
  if (!canUseFreighterApp()) return null
  return Promise.race([
    loadFreighterApp(),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("WalletConnect took too long")), APP_TIMEOUT_MS),
    ),
  ])
}

async function loadAlbedo(): Promise<WalletCliente> {
  const { default: albedo } = await import("@albedo-link/intent")
  return {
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
  }
}

/** If one wallet fails to load, the customer still has the others. */
async function orNull<T>(wallet: Promise<T>): Promise<T | null> {
  return wallet.catch((e) => {
    console.error("Could not load a wallet:", e)
    return null
  })
}

/**
 * Wallets disponibles en este navegador, primero las que el cliente tiene
 * instaladas. Se cargan antes de mostrar los botones porque Albedo abre una
 * ventana: si hubiera que esperar una descarga después del toque, el navegador
 * la bloquearía.
 */
export async function cargarWallets(): Promise<WalletCliente[]> {
  const [freighter, injected, albedo] = await Promise.all([
    orNull(findFreighter()),
    orNull(findInjectedWallets()),
    orNull(loadAlbedo()),
  ])
  return [freighter, ...(injected ?? []), albedo].filter((w) => w !== null)
}
