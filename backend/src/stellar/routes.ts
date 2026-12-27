import { type RequestHandler, type Response, Router } from "express";
import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import { validateBody, validateQuery } from "../http/validateRequest.js";
import { parseAmount } from "./amounts.js";
import { sessionUser } from "./auth.js";
import { EXPLORER_URL, PLATFORM_FEE_BPS, POS_CONTRACT, STELLAR_NETWORK, USDC } from "./config.js";
import * as checkout from "./checkout.js";
import * as distributions from "./distributions.js";
import { startEmailPayment, submitEmailPayment } from "./emailPayments.js";
import { StellarError } from "./errors.js";
import * as service from "./service.js";
import { MAX_DESTINOS } from "./splits.js";

const direccion = z
  .string()
  .refine((v) => StrKey.isValidEd25519PublicKey(v), "expected a Stellar account (G...)");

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
    .refine((v) => Buffer.byteLength(v) <= 28, "must be 28 bytes or less")
    .optional(),
});
export const signatureSchema = z.object({
  signature: z.string().regex(/^(0x)?[0-9a-fA-F]{128}$/, "expected a 64-byte signature in hex"),
});
export const splitsSchema = z.object({
  mode: z.enum(["MANUAL", "AUTOMATIC"]).optional(),
  splits: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(40),
        address: direccion,
        percentage: z.number().int().min(1).max(100),
      }),
    )
    .max(MAX_DESTINOS)
    .refine(
      (s) => s.length === 0 || s.reduce((total, d) => total + d.percentage, 0) === 100,
      "percentages must add up to 100",
    )
    .refine((s) => new Set(s.map((d) => d.address)).size === s.length, "an account is repeated"),
});
const payerSchema = z.object({ address: direccion });
const signedSchema = z.object({ signedXdr: z.string().min(1).max(10_000) });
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
      res.status(502).json({ error: "We couldn't complete the operation. Please try again." });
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
      posContract: POS_CONTRACT,
    });
  });

  // Página de cobro: la usa el cliente, que no tiene sesión.
  router.get(
    "/checkout/:id",
    responder((_user, req) => checkout.getCheckout(String(req.params.id))),
  );
  router.post(
    "/checkout/:id/transaction",
    validateBody(payerSchema),
    responder((_user, req) =>
      checkout.buildCheckoutPayment(String(req.params.id), req.body.address),
    ),
  );
  router.post(
    "/checkout/:id/submit",
    validateBody(signedSchema),
    responder((_user, req) =>
      checkout.submitCheckout(String(req.params.id), req.body.signedXdr),
    ),
  );

  router.use(requireSession);

  // Customer who pays with an email instead of a wallet.
  router.post(
    "/checkout/:id/email-payment",
    validateBody(payerSchema),
    responder(
      (user, req) => startEmailPayment(user, String(req.params.id), req.body.address),
      201,
    ),
  );
  router.post(
    "/checkout/:id/email-payment/:paymentId/submit",
    validateBody(signatureSchema),
    responder((user, req) =>
      submitEmailPayment(
        user,
        String(req.params.id),
        String(req.params.paymentId),
        req.body.signature,
      ),
    ),
  );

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
  router.get("/splits", responder((user) => service.getSplits(user)));
  router.post(
    "/splits",
    validateBody(splitsSchema),
    responder((user, req) => service.setSplits(user, req.body.splits, req.body.mode)),
  );
  router.get("/distributions", responder((user) => distributions.getDistributions(user)));
  router.post(
    "/distributions",
    responder((user) => distributions.startDistribution(user), 201),
  );
  router.post(
    "/distributions/discard",
    responder((user) => distributions.discardPending(user)),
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
  router.post(
    "/charges/:id/cancel",
    responder((user, req) => service.cancelCharge(user, String(req.params.id))),
  );

  return router;
}
