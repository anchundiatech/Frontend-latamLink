// What the Stellar end-to-end scripts share: the real service on a local port,
// users with a test session (no Privy) and the calls of the public payment page.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { SignJWT, generateKeyPair } from "jose";
import { requireSession } from "../src/stellar/auth.js";
import { NETWORK_PASSPHRASE } from "../src/stellar/config.js";
import { createStellarApp } from "../src/stellarServer.js";

export async function startService() {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const server = createServer(createStellarApp(requireSession("e2e", async () => publicKey)));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/stellar`;
  const run = Date.now();

  const request = async (method: "GET" | "POST", path: string, body?: unknown, token?: string) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json()) as any };
  };

  return {
    close: () => server.close(),
    /** The payment page of a customer without a session. */
    page: (method: "GET" | "POST", path: string, body?: unknown) =>
      request(method, `/checkout/${path}`, body),
    user: async (name: string) => {
      const token = await new SignJWT({})
        .setProtectedHeader({ alg: "ES256" })
        .setSubject(`did:privy:e2e-${run}-${name}`)
        .setIssuer("privy.io")
        .setAudience("e2e")
        .setExpirationTime("10m")
        .sign(privateKey);
      return (method: "GET" | "POST", path: string, body?: unknown) =>
        request(method, path, body, token);
    },
  };
}

export type User = Awaited<ReturnType<Awaited<ReturnType<typeof startService>>["user"]>>;

/** What an embedded wallet does: it signs a hash and never sees the transaction. */
export const signHash = (key: Keypair, hash: string) => ({
  signature: Buffer.from(key.sign(Buffer.from(hash.slice(2), "hex"))).toString("hex"),
});

/** What an external wallet does: it receives the transaction and returns it signed. */
export function signXdr(xdr: string, key: Keypair) {
  const tx = TransactionBuilder.fromXDR(xdr, NETWORK_PASSPHRASE);
  tx.sign(key);
  return { signedXdr: tx.toXDR() };
}

/** Pays with an email like the page does: sets the account up first if needed. */
export async function payWithEmail(customer: User, key: Keypair, chargeId: string) {
  const path = `/checkout/${chargeId}/email-payment`;
  const steps: string[] = [];
  for (;;) {
    const started = await customer("POST", path, { address: key.publicKey() });
    if (started.status !== 201) return { ...started, steps };
    steps.push(started.body.step);
    const sent = await customer(
      "POST",
      `${path}/${started.body.id}/submit`,
      signHash(key, started.body.hashToSign),
    );
    if (sent.status !== 200 || started.body.step === "PAY") return { ...sent, steps };
  }
}
