const CLUSTER = (process.env.NEXT_PUBLIC_CLUSTER as "devnet" | "mainnet") ?? "devnet";

const mints = {
  mainnet: {
    usdc: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    sol: "So11111111111111111111111111111111111111112",
  },
  devnet: {
    usdc: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
    sol: "So11111111111111111111111111111111111111112",
  },

}

export const config = {
  // Red sobre la que se cobra. Solana sigue siendo la opción por defecto.
  paymentNetwork: process.env.NEXT_PUBLIC_PAYMENT_NETWORK === "stellar" ? "stellar" : "solana",
  // Sin barra final: las rutas ya empiezan con "/" y "//health" da 404.
  stellarApiUrl: (process.env.NEXT_PUBLIC_STELLAR_API_URL ?? "http://localhost:3003").trim().replace(/\/+$/, ""),
  /** Public ID from dashboard.reown.com. Without it, the Freighter app is not offered. */
  walletConnectProjectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "",
  privyAppId: process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "",
  programId: process.env.NEXT_PUBLIC_PROGRAM_ID ?? "",
  cluster: CLUSTER,
  rpcEndpoint: process.env.NEXT_PUBLIC_RPC_URL ?? "https://api.devnet.solana.com",
  usdcMint: mints[CLUSTER].usdc,
  solMint: mints[CLUSTER].sol,
  appName: "LatamLink Pay",
  appDescription: "Accept Stablecoin Payments in Minutes",
  maxDestinations: 10,
  defaultFeeBps: 50,
  defaultPosFeeBps: 30,
}

// Fijo durante toda la ejecución: los hooks se eligen una sola vez, al importar.
export const esStellar = config.paymentNetwork === "stellar"

export const navigation = [

  { name: "Dashboard", href: "/portal/dashboard", icon: "layout-dashboard" },
  { name: "POS Terminal", href: "/portal/pos", icon: "credit-card" },
  { name: "Split Routing", href: "/portal/split-routing", icon: "git-branch" },
  { name: "Transactions", href: "/portal/transactions", icon: "arrow-left-right" },
  { name: "Settings", href: "/portal/settings", icon: "settings" },
]
