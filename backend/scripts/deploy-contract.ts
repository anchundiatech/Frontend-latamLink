// Publishes the payment contract on testnet and prints its address. Build it
// first: cd contracts/latamlink-pos && stellar contract build
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  Address,
  Contract,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  NETWORK_PASSPHRASE,
  PLATFORM_FEE_BPS,
  USDC,
  platformKeypair,
  sorobanRpc,
} from "../src/stellar/config.js";

const wasmPath =
  process.argv[2] ??
  fileURLToPath(
    new URL(
      "../../contracts/latamlink-pos/target/wasm32v1-none/release/latamlink_pos.wasm",
      import.meta.url,
    ),
  );
const platform = platformKeypair();
// The network archives a contract nobody renews. Paying for it here keeps the
// cost out of the customers' payments. Run this again before it runs out.
const KEEP_FOR_LEDGERS = 60 * 17_280; // about 60 days

/** Everything here can be repeated safely: a transaction only enters once. */
async function retry<T>(request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (err) {
      if (attempt === 5) throw err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

async function send(label: string, op: xdr.Operation, data?: xdr.SorobanTransactionData) {
  const builder = new TransactionBuilder(
    await retry(() => sorobanRpc.getAccount(platform.publicKey())),
    { fee: "10000", networkPassphrase: NETWORK_PASSPHRASE },
  )
    .addOperation(op)
    .setTimeout(120);
  if (data) builder.setSorobanData(data);
  const unsigned = builder.build();
  const tx = await retry(() => sorobanRpc.prepareTransaction(unsigned));
  tx.sign(platform);
  const sent = await retry(() => sorobanRpc.sendTransaction(tx));
  if (sent.status === "ERROR") throw new Error(`${label}: the network rejected it`);
  const result = await retry(() => sorobanRpc.pollTransaction(sent.hash, { attempts: 40 }));
  if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`${label} failed: ${sent.hash}`);
  }
  console.log(`${label}: ${sent.hash}`);
  return result.returnValue;
}

const wasmHash = scValToNative(
  (await send("Upload", Operation.uploadContractWasm({ wasm: readFileSync(wasmPath) })))!,
) as Buffer;
const created = await send(
  "Deploy",
  Operation.createCustomContract({
    address: new Address(platform.publicKey()),
    wasmHash,
    constructorArgs: [
      new Address(USDC.contractId(NETWORK_PASSPHRASE)).toScVal(),
      new Address(platform.publicKey()).toScVal(),
      nativeToScVal(PLATFORM_FEE_BPS, { type: "u32" }),
    ],
  }),
);
const id = Address.fromScVal(created!).toString();

const instance = new Contract(id).getFootprint();
const code = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: wasmHash }));
await send(
  "Renew",
  Operation.extendFootprintTtl({ extendTo: KEEP_FOR_LEDGERS }),
  new SorobanDataBuilder().setReadOnly([instance, code]).build(),
);

console.log(`\nSTELLAR_POS_CONTRACT=${id}`);
