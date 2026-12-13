import "server-only";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { idpBaseUrl, IDP_ISSUER, GATEWAY_AUDIENCE, SESSION_TTL_S, demoMfaBypass } from "../config";
import { idpClientSecret, idpControlSecret } from "../idp";

/**
 * Gateway-side client for the external identity provider (integration flow, SR07, T07).
 * Fail closed: an outage, a timeout, a non-200 answer, a body that is not the expected JSON,
 * or a token whose signature does not verify all end the same way — no session is created.
 */
export class IdpUnavailableError extends Error {
  constructor(public reason: "outage" | "timeout" | "malformed" | "bad_signature" | "http_error") {
    super(`identity provider unavailable: ${reason}`);
  }
}

const TIMEOUT_MS = 3000;

export async function callIdp<T = Record<string, unknown>>(op: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${idpBaseUrl()}/api/idp/${op}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-idp-client": idpClientSecret() },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    throw new IdpUnavailableError((e as Error).name === "TimeoutError" ? "timeout" : "outage");
  }
  if (res.status >= 500) throw new IdpUnavailableError(res.status === 504 ? "timeout" : "outage");
  if (res.status !== 200 && res.status !== 400) throw new IdpUnavailableError("http_error");
  if (!(res.headers.get("content-type") ?? "").includes("application/json")) throw new IdpUnavailableError("malformed");
  try {
    const data = (await res.json()) as T;
    if (!data || typeof data !== "object") throw new Error();
    return data;
  } catch {
    throw new IdpUnavailableError("malformed");
  }
}

export async function controlIdp(mode: string, by: string) {
  const res = await fetch(`${idpBaseUrl()}/api/idp/control`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-idp-control": idpControlSecret() },
    body: JSON.stringify({ mode, by }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error("control call failed");
}

let jwksSet: ReturnType<typeof createRemoteJWKSet> | null = null;
function keySet() {
  jwksSet ??= createRemoteJWKSet(new URL(`${idpBaseUrl()}/api/idp/jwks`), {
    timeoutDuration: TIMEOUT_MS,
    cacheMaxAge: 10 * 60 * 1000,
    cooldownDuration: 30 * 1000,
  });
  return jwksSet;
}

/** Verifies an IdP-issued token: algorithm pinned to EdDSA, issuer, audience, type and lifetime all checked. */
export async function verifyIdpToken(token: string, typ: "session" | "mfa" | "stepup"): Promise<JWTPayload & Record<string, unknown>> {
  if (token.length > 4096) throw new Error("token_oversized");
  const { payload } = await jwtVerify(token, keySet(), {
    algorithms: ["EdDSA"],
    issuer: IDP_ISSUER,
    audience: GATEWAY_AUDIENCE,
    requiredClaims: ["exp", "iat", "sub", "jti"],
  });
  if (payload.typ !== typ) throw new Error("wrong_token_type");
  if (typ === "session") {
    if ((payload.exp ?? 0) - (payload.iat ?? 0) > SESSION_TTL_S) throw new Error("lifetime_exceeds_policy");
    const amr = payload.amr as string[] | undefined;
    // A session started with the demo code is only honoured while the demo switch is on (R16).
    const second = amr?.includes("otp") || amr?.includes("rec") || (amr?.includes("demo") && demoMfaBypass());
    if (!amr?.includes("pwd") || !second) throw new Error("mfa_missing");
  }
  return payload as JWTPayload & Record<string, unknown>;
}

/** Used for the "forged" fault: anything that fails signature verification is treated as an IdP failure. */
export async function verifyIssued(token: string, typ: "session" | "mfa" | "stepup") {
  try {
    return await verifyIdpToken(token, typ);
  } catch {
    throw new IdpUnavailableError("bad_signature");
  }
}
