import { config } from "@/lib/config"
import { CanceladoPorCliente, type WalletCliente } from "./walletTypes"

// Freighter on a phone is an app, not an extension, so the page reaches it with
// WalletConnect: the link opens the app, and the answers come back through the
// relay while the customer returns to the browser.

const APP_LINK = "freighterwallet://"
const CHAIN = "stellar:testnet"
/** WalletConnect codes for "the user said no", when connecting and when signing. */
const REJECTED = new Set([4001, 5000, 5001, 5002])

const isPhone = () => /iPhone|iPad|Android/i.test(navigator.userAgent)

export const canUseFreighterApp = () => Boolean(config.walletConnectProjectId) && isPhone()

function toError(e: unknown): Error {
  const { code, message } = (e ?? {}) as { code?: number; message?: string }
  if ((code && REJECTED.has(code)) || /reject|declin/i.test(message ?? "")) {
    return new CanceladoPorCliente()
  }
  return new Error(message ?? "Freighter didn't answer. Please try again.")
}

function openApp(path = "") {
  window.location.href = `${APP_LINK}${path}`
}

export async function loadFreighterApp(): Promise<WalletCliente> {
  const { SignClient } = await import("@walletconnect/sign-client")
  const client = await SignClient.init({
    projectId: config.walletConnectProjectId,
    metadata: {
      name: "LatamLink Pay",
      description: "Pay in USDC on Stellar",
      url: window.location.origin,
      icons: [`${window.location.origin}/Logo.webp`],
    },
  })
  let topic = ""

  return {
    id: "freighter-app",
    name: "Freighter",
    conectar: async () => {
      try {
        const { uri, approval } = await client.connect({
          optionalNamespaces: {
            stellar: { methods: ["stellar_signXDR"], chains: [CHAIN], events: ["accountsChanged"] },
          },
        })
        openApp(`wc?uri=${encodeURIComponent(uri!)}`)
        const session = await approval()
        // "stellar:testnet:G...". On another network there is no testnet account.
        const account = session.namespaces.stellar?.accounts.find((a) => a.startsWith(`${CHAIN}:`))
        if (!account) throw new Error("Switch Freighter to Testnet and try again.")
        topic = session.topic
        return account.slice(CHAIN.length + 1)
      } catch (e) {
        throw toError(e)
      }
    },
    firmar: async (xdr) => {
      try {
        const answer = client.request<{ signedXDR: string }>({
          topic,
          chainId: CHAIN,
          request: { method: "stellar_signXDR", params: { xdr } },
        })
        openApp()
        return (await answer).signedXDR
      } catch (e) {
        throw toError(e)
      }
    },
  }
}
