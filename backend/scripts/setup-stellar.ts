// Prepara la cuenta de la plataforma en testnet: la crea, le pide XLM de prueba
// a Friendbot y le habilita USDC. Se puede repetir sin efectos.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { KEYS_DIR } from "../src/config.js";
import { NETWORK_PASSPHRASE, USDC, horizon, platformKeypair } from "../src/stellar/config.js";
import { getAccount } from "../src/stellar/network.js";

const archivo = join(KEYS_DIR, "stellar-platform.secret");
if (!process.env.STELLAR_PLATFORM_SECRET && !existsSync(archivo)) {
  mkdirSync(KEYS_DIR, { recursive: true });
  writeFileSync(archivo, Keypair.random().secret(), { mode: 0o600 });
  console.log(`Clave nueva en ${archivo}`);
}

const platform = platformKeypair();
let cuenta = await getAccount(platform.publicKey());
if (!cuenta) {
  const res = await fetch(`https://friendbot.stellar.org?addr=${platform.publicKey()}`);
  if (!res.ok) throw new Error(`Friendbot respondió ${res.status}`);
  cuenta = await getAccount(platform.publicKey());
}
if (cuenta!.usdc === null) {
  const tx = new TransactionBuilder(cuenta!.account, {
    fee: "10000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(Operation.changeTrust({ asset: USDC }))
    .setTimeout(60)
    .build();
  tx.sign(platform);
  await horizon.submitTransaction(tx);
}
console.log(`Plataforma lista: ${platform.publicKey()}`);
