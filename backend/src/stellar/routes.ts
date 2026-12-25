import { type RequestHandler, type Response, Router } from "express";
import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import { validateBody, validateQuery } from "../http/validateRequest.js";
import { parseAmount } from "./amounts.js";
import { sessionUser } from "./auth.js";
import { EXPLORER_URL, PLATFORM_FEE_BPS, STELLAR_NETWORK, USDC } from "./config.js";
import { StellarError } from "./errors.js";
import * as service from "./service.js";

const direccion = z
  .string()
  .refine((v) => StrKey.isValidEd25519PublicKey(v), "se esperaba una cuenta de Stellar (G...)");

const monto = z.string().transform((v, ctx) => {
  try {
    return parseAmount(v);
  } catch (err) {
    ctx.addIssue({ code: "custom", message: (err as Error).message });
    return z.NEVER;
  }
});

export const activationSchema = z.object({
  address: direccion,
  name: z.string().trim().min(1).max(64),
});
export const chargeSchema = z.object({
  amount: monto,
  concept: z.string().trim().min(1).max(60).optional(),
});
export const payoutSchema = z.object({
  destination: direccion,
  amount: monto,
  memo: z
    .string()
    .trim()
    .min(1)
    .refine((v) => Buffer.byteLength(v) <= 28, "admite hasta 28 bytes")
    .optional(),
});
export const signatureSchema = z.object({
  signature: z.string().regex(/^(0x)?[0-9a-fA-F]{128}$/, "se esperaba una firma de 64 bytes en hex"),
});
const listSchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });

function responder(
  fn: (userId: string, req: Parameters<RequestHandler>[0], res: Response) => Promise<unknown>,
  status = 200,
): RequestHandler {
  return async (req, res) => {
    try {
      res.status(status).json(await fn(sessionUser(res), req, res));
    } catch (err) {
      if (err instanceof StellarError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      // Los errores internos pueden incluir rutas o datos de conexión.
      console.error("[stellar]", err);
      res.status(502).json({ error: "No pudimos completar la operación. Probá de nuevo." });
    }
  };
}

const limite = (req: unknown) => (req as { validatedQuery: { limit: number } }).validatedQuery.limit;

export function createStellarRouter(requireSession: RequestHandler): Router {
  const router = Router();

  router.get("/config", (_req, res) => {
    res.json({
      network: STELLAR_NETWORK,
      explorerUrl: EXPLORER_URL,
      asset: { code: USDC.getCode(), issuer: USDC.getIssuer(), decimals: 7 },
      platformFeeBps: PLATFORM_FEE_BPS,
    });
  });

  router.use(requireSession);

  router.get("/me", responder((user) => service.getMe(user)));
  router.post(
    "/activation",
    validateBody(activationSchema),
    responder((user, req) => service.startActivation(user, req.body), 201),
  );
  router.post(
    "/payouts",
    validateBody(payoutSchema),
    responder((user, req) => service.startPayout(user, req.body), 201),
  );
  router.get(
    "/payouts",
    validateQuery(listSchema),
    responder((user, req) => service.listPayouts(user, limite(req))),
  );
  router.post(
    "/intents/:id/submit",
    validateBody(signatureSchema),
    responder((user, req) => service.submitIntent(user, String(req.params.id), req.body.signature)),
  );
  router.get(
    "/intents/:id",
    responder((user, req) => service.refreshIntent(user, String(req.params.id))),
  );
  router.post(
    "/charges",
    validateBody(chargeSchema),
    responder((user, req) => service.createCharge(user, req.body), 201),
  );
  router.get(
    "/charges",
    validateQuery(listSchema),
    responder((user, req) => service.listCharges(user, limite(req))),
  );
  router.get(
    "/charges/:id",
    responder((user, req) => service.getCharge(user, String(req.params.id))),
  );

  return router;
}
