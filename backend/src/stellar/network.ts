import {
  Account,
  type FeeBumpTransaction,
  NotFoundError,
  type Transaction,
} from "@stellar/stellar-sdk";
import { USDC, horizon } from "./config.js";
import { parseAmount } from "./amounts.js";
import type { HorizonPayment } from "./charges.js";

export interface AccountState {
  account: Account;
  /** Saldo de USDC en unidades mínimas, o null si no tiene USDC habilitado. */
  usdc: bigint | null;
  /** SEP-29: la cuenta (p. ej. de un exchange) exige memo para acreditar. */
  memoRequired: boolean;
}

/** null si la cuenta todavía no existe en la red. */
export async function getAccount(address: string): Promise<AccountState | null> {
  try {
    const datos = await horizon.loadAccount(address);
    const linea = datos.balances.find(
      (b) =>
        "asset_code" in b &&
        b.asset_code === USDC.getCode() &&
        b.asset_issuer === USDC.getIssuer(),
    );
    return {
      account: new Account(address, datos.sequenceNumber()),
      usdc: linea ? (Number(linea.balance) === 0 ? 0n : parseAmount(linea.balance)) : null,
      // "MQ==" es "1" en base64, el formato en que Horizon devuelve los datos.
      memoRequired: datos.data_attr["config.memo_required"] === "MQ==",
    };
  } catch (err) {
    if (err instanceof NotFoundError) return null;
    throw err;
  }
}

export type SubmitResult =
  | { estado: "confirmada" }
  | { estado: "rechazada"; codigos: string[] }
  /** La red no respondió a tiempo: puede haber entrado. Se consulta por hash. */
  | { estado: "incierta" };

export async function submit(tx: Transaction | FeeBumpTransaction): Promise<SubmitResult> {
  try {
    await horizon.submitTransaction(tx, { skipMemoRequiredCheck: true });
    return { estado: "confirmada" };
  } catch (err) {
    const codigos = (
      err as {
        response?: {
          data?: {
            extras?: {
              result_codes?: {
                transaction?: string;
                inner_transaction?: string;
                operations?: string[];
              };
            };
          };
        };
      }
    ).response?.data?.extras?.result_codes;
    if (!codigos) return { estado: "incierta" };
    return {
      estado: "rechazada",
      codigos: [codigos.transaction, codigos.inner_transaction, ...(codigos.operations ?? [])].filter(
        (c): c is string => Boolean(c),
      ),
    };
  }
}

export async function findTransaction(hash: string): Promise<"exitosa" | "fallida" | null> {
  try {
    const tx = await horizon.transactions().transaction(hash).call();
    return tx.successful ? "exitosa" : "fallida";
  } catch (err) {
    if (err instanceof NotFoundError) return null;
    throw err;
  }
}

/** Posición actual del historial de la cuenta: un cobro nuevo mira desde ahí. */
export async function latestCursor(address: string): Promise<string> {
  const { records } = await horizon.payments().forAccount(address).order("desc").limit(1).call();
  return records[0]?.paging_token ?? "0";
}

const PAGINA = 100;
const MAX_PAGINAS = 5;

/**
 * Pagos posteriores al cursor. Devuelve también hasta dónde se leyó: si alguien
 * inunda la cuenta de pagos, la próxima consulta sigue desde ahí.
 */
export async function paymentsSince(
  address: string,
  cursor: string,
): Promise<{ pagos: HorizonPayment[]; cursor: string }> {
  const pagos: HorizonPayment[] = [];
  for (let i = 0; i < MAX_PAGINAS; i++) {
    const { records } = await horizon
      .payments()
      .forAccount(address)
      .cursor(cursor)
      .order("asc")
      .limit(PAGINA)
      .join("transactions")
      .call();
    pagos.push(...(records as unknown as HorizonPayment[]));
    cursor = records.at(-1)?.paging_token ?? cursor;
    if (records.length < PAGINA) break;
  }
  return { pagos, cursor };
}
