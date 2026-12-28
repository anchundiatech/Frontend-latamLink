export interface WalletCliente {
  id: "freighter" | "freighter-app" | "albedo" | "rabet" | "hana"
  name: string
  /** Asks for permission and returns the account (G...) that will pay. */
  conectar: () => Promise<string>
  /** Returns the signed XDR. It never submits it: the server does. */
  firmar: (xdr: string, address: string, networkPassphrase: string) => Promise<string>
}

/** The customer closed or declined the request: not an error to explain. */
export class CanceladoPorCliente extends Error {}
