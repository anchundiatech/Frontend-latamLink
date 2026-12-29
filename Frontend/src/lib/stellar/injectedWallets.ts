import { CanceladoPorCliente, type WalletCliente } from "./walletTypes"

// Extensions other than Freighter. Each one adds its own object to the page, and
// that is how we know it is installed. Only those that can sign for testnet.

interface Rabet {
  connect: () => Promise<{ publicKey: string }>
  sign: (xdr: string, network: "mainnet" | "testnet") => Promise<{ xdr: string }>
}

interface Hana {
  getPublicKey: () => Promise<string>
  signTransaction: (request: {
    xdr: string
    accountToSign: string
    networkPassphrase: string
  }) => Promise<string>
}

type WalletWindow = Window & { rabet?: Rabet; hanaWallet?: { stellar?: Hana } }

/** Rabet adds its object a moment after the page loads. */
const INJECTION_MS = 100

function toError(e: unknown): Error {
  const message = typeof e === "string" ? e : (e as { message?: string } | null)?.message
  return /reject|declin|denied|cancel/i.test(message ?? "")
    ? new CanceladoPorCliente()
    : new Error(message || "Wallet error")
}

async function ask<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request()
  } catch (e) {
    throw toError(e)
  }
}

export async function findInjectedWallets(): Promise<WalletCliente[]> {
  await new Promise((resolve) => setTimeout(resolve, INJECTION_MS))
  const { rabet, hanaWallet } = window as WalletWindow
  const hana = hanaWallet?.stellar
  const found: WalletCliente[] = []

  if (rabet) {
    found.push({
      id: "rabet",
      name: "Rabet",
      conectar: () => ask(async () => (await rabet.connect()).publicKey),
      firmar: (xdr, _address, networkPassphrase) =>
        ask(async () => {
          const network = networkPassphrase.startsWith("Test") ? "testnet" : "mainnet"
          return (await rabet.sign(xdr, network)).xdr
        }),
    })
  }
  if (hana) {
    found.push({
      id: "hana",
      name: "Hana",
      conectar: () => ask(() => hana.getPublicKey()),
      firmar: (xdr, accountToSign, networkPassphrase) =>
        ask(() => hana.signTransaction({ xdr, accountToSign, networkPassphrase })),
    })
  }
  return found
}
