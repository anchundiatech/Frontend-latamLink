import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Asset, Horizon, Keypair, Networks, StrKey, rpc } from "@stellar/stellar-sdk";
import { KEYS_DIR } from "../config.js";
import { parseAmount } from "./amounts.js";

function enteroDeEntorno(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid configuration: ${name}="${raw}" is not a valid integer`);
  }
  return value;
}

// Mainnet es una decisión aparte (issue #33, decisión 9): mientras no se tome,
// el servicio no arranca contra otra red por un error de configuración.
const red = process.env.STELLAR_NETWORK || "testnet";
if (red !== "testnet") {
  throw new Error(`STELLAR_NETWORK="${red}" is not enabled: only testnet for now`);
}
export const STELLAR_NETWORK = "testnet" as const;
export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const HORIZON_URL = process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
export const EXPLORER_URL = "https://stellar.expert/explorer/testnet";

// USDC de Circle en testnet:
// https://developers.circle.com/stablecoins/usdc-contract-addresses
export const USDC = new Asset(
  "USDC",
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
);

// PORT es lo que asigna el proveedor de hosting; en local conviven varios
// servicios y se usa STELLAR_PORT.
export const STELLAR_PORT = enteroDeEntorno(
  "STELLAR_PORT",
  process.env.RENDER ? enteroDeEntorno("PORT", 3003) : 3003,
);
// El POS consulta el estado del cobro cada pocos segundos: el límite general
// del relayer (30 por minuto) lo cortaría a mitad de un cobro.
export const STELLAR_RATE_LIMIT_MAX = enteroDeEntorno("STELLAR_RATE_LIMIT_MAX", 240);

// Comisión de la plataforma, en puntos básicos. Se cobra al retirar.
export const PLATFORM_FEE_BPS = enteroDeEntorno("STELLAR_PLATFORM_FEE_BPS", 80);
if (PLATFORM_FEE_BPS >= 10_000) {
  throw new Error("STELLAR_PLATFORM_FEE_BPS must be less than 10000");
}

// Cada activación inmoviliza 1,5 XLM de la plataforma y cada retiro le cuesta
// la comisión de red: sin techo, cualquiera con un email podría vaciarla.
export const DAILY_ACTIVATIONS_CAP = enteroDeEntorno("STELLAR_DAILY_ACTIVATIONS_CAP", 50);
export const DAILY_PAYOUTS_PER_MERCHANT = enteroDeEntorno("STELLAR_DAILY_PAYOUTS_PER_MERCHANT", 20);

// Test USDC a customer who pays with an email receives the first time, so they
// can try it without a faucet. "0" turns it off. Testnet only, like the service.
const testBalance = process.env.STELLAR_TEST_BALANCE || "5";
export const TEST_BALANCE = testBalance === "0" ? 0n : parseAmount(testBalance);
export const DAILY_TEST_BALANCES_CAP = enteroDeEntorno("STELLAR_DAILY_TEST_BALANCES_CAP", 100);

export const horizon = new Horizon.Server(HORIZON_URL);

export const SOROBAN_RPC_URL =
  process.env.STELLAR_SOROBAN_RPC_URL || "https://soroban-testnet.stellar.org";
export const sorobanRpc = new rpc.Server(SOROBAN_RPC_URL);

// Contract that takes the payments (`pnpm run deploy:contract`). Without it, the
// customer pays with a classic transaction and the server adds the memo.
export const POS_CONTRACT = process.env.STELLAR_POS_CONTRACT?.trim() || null;
if (POS_CONTRACT && !StrKey.isValidContract(POS_CONTRACT)) {
  throw new Error(`STELLAR_POS_CONTRACT="${POS_CONTRACT}" is not a contract address (C...)`);
}

/** Cuenta que patrocina activaciones, paga la red y recibe las comisiones. */
let cachedPlatform: Keypair | null = null;

export function platformKeypair(): Keypair {
  if (!cachedPlatform) {
    const { STELLAR_PLATFORM_SECRET, RENDER } = process.env;
    if (!STELLAR_PLATFORM_SECRET && RENDER) {
      throw new Error("Missing STELLAR_PLATFORM_SECRET environment variable in production");
    }
    // Locally, the file that `pnpm run setup:stellar` creates.
    const secret =
      STELLAR_PLATFORM_SECRET || readFileSync(join(KEYS_DIR, "stellar-platform.secret"), "utf8");
    cachedPlatform = Keypair.fromSecret(secret.trim());
  }
  return cachedPlatform;
}
