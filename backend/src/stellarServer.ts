import express, { type Express, type RequestHandler } from "express";
import { ALLOWED_ORIGINS, RATE_LIMIT_WINDOW_MS, TRUSTED_PROXY_HOPS } from "./config.js";
import { cors } from "./http/cors.js";
import { rateLimit } from "./http/rateLimit.js";
import { requireSession } from "./stellar/auth.js";
import { STELLAR_PORT, STELLAR_RATE_LIMIT_MAX, platformKeypair } from "./stellar/config.js";
import { createStellarRouter } from "./stellar/routes.js";

/** Servicio de Stellar. Va aparte del relayer: no necesita las claves de Solana. */
export function createStellarApp(
  session: RequestHandler = requireSession(process.env.PRIVY_APP_ID ?? ""),
): Express {
  const app = express();
  app.set("trust proxy", TRUSTED_PROXY_HOPS);
  app.use(cors(ALLOWED_ORIGINS));
  app.use(express.json({ limit: "20kb" }));
  app.use(rateLimit({ windowMs: RATE_LIMIT_WINDOW_MS, max: STELLAR_RATE_LIMIT_MAX }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use("/stellar", createStellarRouter(session));
  return app;
}

const isMain = process.argv[1]?.endsWith("stellarServer.ts");
if (isMain) {
  // Falla al arrancar, y no en el primer cobro, si falta la clave.
  const platform = platformKeypair().publicKey();
  createStellarApp().listen(STELLAR_PORT, () => {
    console.log(`Servicio Stellar escuchando en :${STELLAR_PORT} (plataforma ${platform})`);
  });
}
