import type { RequestHandler, Response } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export function privyKeys(appId: string): JWTVerifyGetKey {
  return createRemoteJWKSet(
    new URL(`https://auth.privy.io/api/v1/apps/${encodeURIComponent(appId)}/jwks.json`),
  );
}

/**
 * Verifica el access token de Privy. La identidad sale siempre de acá y nunca
 * del cuerpo de la petición. Sin App ID responde 503: nunca queda abierto.
 */
export function requireSession(appId: string, keys?: JWTVerifyGetKey): RequestHandler {
  const getKey = keys ?? (appId ? privyKeys(appId) : null);
  return async (req, res, next) => {
    if (!appId || !getKey) {
      res.status(503).json({ error: "Service disabled: PRIVY_APP_ID is not set" });
      return;
    }
    const token = /^Bearer (.+)$/.exec(req.header("Authorization") ?? "")?.[1];
    if (!token) {
      res.status(401).json({ error: "You need to sign in" });
      return;
    }
    try {
      const { payload } = await jwtVerify(token, getKey, {
        issuer: "privy.io",
        audience: appId,
        algorithms: ["ES256"],
        requiredClaims: ["sub", "exp"],
      });
      res.locals.userId = payload.sub;
    } catch (err) {
      console.warn("[stellar] session rejected:", (err as Error).message);
      res.status(401).json({ error: "Your session is invalid or has expired" });
      return;
    }
    next();
  };
}

export function sessionUser(res: Response): string {
  return res.locals.userId as string;
}
