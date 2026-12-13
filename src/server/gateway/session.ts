import "server-only";
import { cookies } from "next/headers";
import { db } from "../db";
import { SESSION_COOKIE } from "../config";
import { verifyIdpToken } from "./idpClient";

export interface Session {
  sub: string;
  name: string;
  honorific: string | null;
  roles: string[];
  jti: string;
  exp: number;
  amr: string[];
}

export type SessionResult = { ok: true; session: Session } | { ok: false; reason: string };

export async function isRevoked(jti: string) {
  const r = await db.query("SELECT 1 FROM gateway.revoked_tokens WHERE jti = $1", [jti]);
  return r.length > 0;
}

export async function revoke(jti: string, exp: number) {
  await db.query(
    "INSERT INTO gateway.revoked_tokens (jti, expires_at) VALUES ($1, to_timestamp($2)) ON CONFLICT DO NOTHING",
    [jti, exp],
  );
  await db.query("DELETE FROM gateway.revoked_tokens WHERE expires_at < now() - interval '1 day'");
}

/** Distinct, logged reason codes for every rejection (D01 from PR2). */
export async function checkToken(token: string | undefined): Promise<SessionResult> {
  if (!token) return { ok: false, reason: "token_missing" };
  if (token.length > 4096) return { ok: false, reason: "token_oversized" };
  try {
    const p = await verifyIdpToken(token, "session");
    if (await isRevoked(String(p.jti))) return { ok: false, reason: "token_revoked" };
    return {
      ok: true,
      session: {
        sub: String(p.sub),
        name: String(p.name),
        honorific: (p.honorific as string) ?? null,
        roles: p.roles as string[],
        jti: String(p.jti),
        exp: Number(p.exp),
        amr: p.amr as string[],
      },
    };
  } catch (e) {
    const code = (e as { code?: string }).code;
    const reason =
      code === "ERR_JWT_EXPIRED" ? "token_expired"
      : code === "ERR_JWS_SIGNATURE_VERIFICATION_FAILED" || code === "ERR_JWKS_NO_MATCHING_KEY" ? "token_bad_signature"
      : code === "ERR_JOSE_ALG_NOT_ALLOWED" ? "token_alg_not_allowed"
      : (e as Error).message === "mfa_missing" ? "token_without_mfa"
      : "token_invalid";
    return { ok: false, reason };
  }
}

/** For server components (page shells). APIs use the gateway wrapper, which also audits failures. */
export async function getSession(): Promise<Session | null> {
  const c = await cookies();
  const r = await checkToken(c.get(SESSION_COOKIE)?.value);
  return r.ok ? r.session : null;
}
