import "server-only";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { SignJWT, jwtVerify, exportJWK } from "jose";
import { db } from "./db";
import { decrypt, dummyHash, encrypt, hmacHex, verifyPassword } from "./crypto";
import { idpSigningKeys, IDP_ISSUER, GATEWAY_AUDIENCE, SESSION_TTL_S, MFA_PENDING_TTL_S, deriveKey, demoMfaBypass, DEMO_MFA_CODE } from "./config";
import { base32Encode, newTotpSecret, otpauthUri, verifyTotp } from "./totp";
import { activeFault } from "./faults";

/**
 * Simulated university identity provider (external dependency, SR05, SR07).
 * It owns credentials and the second factor; the application never sees a password hash or a TOTP
 * secret. Tokens are EdDSA (Ed25519) JWTs; the gateway verifies them against the published JWKS.
 * Reached by the gateway only over HTTP (src/app/api/idp/*), like a real OpenID Connect provider.
 */
const KID = "atrium-idp-1";

export interface Account {
  subject: string;
  username: string;
  display_name: string;
  honorific: string | null;
  roles: string[];
  email: string;
  password_hash: string;
  mfa_enabled: boolean;
  mfa_secret_enc: string | null;
  mfa_pending_enc: string | null;
  recovery_hashes: string[];
  last_totp_step: string | number;
  disabled: boolean;
}

export async function jwks() {
  const jwk = await exportJWK(idpSigningKeys().pub);
  return { keys: [{ ...jwk, kid: KID, alg: "EdDSA", use: "sig" }] };
}

async function sign(claims: Record<string, unknown>, ttl: number, forged: boolean) {
  // "forged" fault: a structurally valid token signed by a key the gateway does not trust.
  const key = forged ? generateKeyPairSync("ed25519").privateKey : idpSigningKeys().priv;
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "EdDSA", kid: KID, typ: "JWT" })
    .setIssuer(IDP_ISSUER)
    .setAudience(GATEWAY_AUDIENCE)
    .setIssuedAt(now)
    .setJti(randomUUID())
    .setExpirationTime(now + ttl)
    .sign(key);
}

async function verifyOwn(token: string, typ: string) {
  const { payload } = await jwtVerify(token, idpSigningKeys().pub, {
    algorithms: ["EdDSA"],
    issuer: IDP_ISSUER,
    audience: GATEWAY_AUDIENCE,
  });
  if (payload.typ !== typ || typeof payload.sub !== "string") throw new Error("wrong token type");
  return payload;
}

async function account(where: "username" | "subject", value: string): Promise<Account | null> {
  const col = where === "username" ? "username" : "subject"; // fixed identifier, never user input
  const rows = await db.query<Account>(`SELECT * FROM idp.accounts WHERE ${col} = $1`, [value]);
  return rows[0] ?? null;
}

function sessionClaims(a: Account, amr: string[]) {
  return { typ: "session", sub: a.subject, name: a.display_name, honorific: a.honorific, roles: a.roles, amr };
}

export async function forgedMode() {
  return (await activeFault("idp")) === "forged";
}

/** Step 1: password. Unknown users and wrong passwords take the same time and get the same answer. */
export async function authenticate(username: string, password: string) {
  const a = await account("username", username);
  const ok = await verifyPassword(password, a?.password_hash ?? (await dummyHash()));
  if (!a || !ok || a.disabled) return { status: "invalid" as const };
  const stage = a.mfa_enabled ? "verify" : "enroll";
  const mfaToken = await sign({ typ: "mfa", sub: a.subject, stage, amr: ["pwd"], username: a.username }, MFA_PENDING_TTL_S, await forgedMode());
  return { status: stage === "verify" ? ("mfa_required" as const) : ("mfa_enroll" as const), mfa_token: mfaToken, subject: a.subject };
}

export async function enrollStart(mfaToken: string) {
  const p = await verifyOwn(mfaToken, "mfa");
  const a = await account("subject", p.sub!);
  if (!a || a.mfa_enabled) throw new Error("not enrollable");
  const secret = newTotpSecret();
  const b32 = base32Encode(secret);
  await db.query("UPDATE idp.accounts SET mfa_pending_enc = $2 WHERE subject = $1", [a.subject, encrypt(b32, "idp:totp-secrets")]);
  return { secret: b32, uri: otpauthUri(b32, a.username) };
}

function newRecoveryCodes() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 8 }, () => {
    const b = randomBytes(8);
    const s = [...b].map((x) => alphabet[x % alphabet.length]).join("");
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}

export async function enrollConfirm(mfaToken: string, code: string) {
  const p = await verifyOwn(mfaToken, "mfa");
  const a = await account("subject", p.sub!);
  if (!a || a.mfa_enabled || !a.mfa_pending_enc) return { status: "invalid" as const };
  const b32 = decrypt(a.mfa_pending_enc, "idp:totp-secrets");
  const { base32Decode } = await import("./totp");
  const demo = demoMfaBypass() && code === DEMO_MFA_CODE;
  const step = demo ? BigInt(a.last_totp_step) : verifyTotp(base32Decode(b32), code, BigInt(a.last_totp_step));
  if (step === null) return { status: "invalid" as const };
  const codes = newRecoveryCodes();
  await db.query(
    `UPDATE idp.accounts SET mfa_enabled = true, mfa_secret_enc = $2, mfa_pending_enc = NULL, mfa_enrolled_at = now(),
            recovery_hashes = $3::jsonb, last_totp_step = $4, last_login_at = now() WHERE subject = $1`,
    [a.subject, a.mfa_pending_enc, JSON.stringify(codes.map((c) => hmacHex("idp:recovery", c))), step.toString()],
  );
  const token = await sign(sessionClaims(a, ["pwd", demo ? "demo" : "otp"]), SESSION_TTL_S, await forgedMode());
  return { status: "ok" as const, session_token: token, recovery_codes: codes, subject: a.subject, method: demo ? "demo_code" : "totp" };
}

async function checkSecondFactor(a: Account, code: string): Promise<"totp" | "recovery" | "demo" | null> {
  if (!a.mfa_enabled || !a.mfa_secret_enc) return null;
  if (demoMfaBypass() && code === DEMO_MFA_CODE) return "demo";
  if (/^\d{6}$/.test(code)) {
    const { base32Decode } = await import("./totp");
    const secret = base32Decode(decrypt(a.mfa_secret_enc, "idp:totp-secrets"));
    const step = verifyTotp(secret, code, BigInt(a.last_totp_step));
    if (step === null) return null;
    // Conditional update closes the race where the same code is presented twice concurrently.
    const r = await db.query("UPDATE idp.accounts SET last_totp_step = $2 WHERE subject = $1 AND last_totp_step < $2 RETURNING 1", [a.subject, step.toString()]);
    return r.length ? "totp" : null;
  }
  const h = hmacHex("idp:recovery", code.toUpperCase());
  if (!a.recovery_hashes.includes(h)) return null;
  const remaining = a.recovery_hashes.filter((x) => x !== h);
  await db.query("UPDATE idp.accounts SET recovery_hashes = $2::jsonb WHERE subject = $1", [a.subject, JSON.stringify(remaining)]);
  return "recovery";
}

export async function verifyMfa(mfaToken: string, code: string) {
  const p = await verifyOwn(mfaToken, "mfa");
  const a = await account("subject", p.sub!);
  if (!a || a.disabled) return { status: "invalid" as const };
  const method = await checkSecondFactor(a, code);
  if (!method) return { status: "invalid" as const, subject: a.subject };
  await db.query("UPDATE idp.accounts SET last_login_at = now() WHERE subject = $1", [a.subject]);
  const token = await sign(sessionClaims(a, ["pwd", method === "totp" ? "otp" : method === "demo" ? "demo" : "rec"]), SESSION_TTL_S, await forgedMode());
  return { status: "ok" as const, session_token: token, subject: a.subject, method: method === "demo" ? "demo_code" : method, recovery_left: method === "recovery" ? a.recovery_hashes.length - 1 : undefined };
}

/** Step-up for privileged actions: a fresh TOTP code yields a 60-second assertion bound to the subject and purpose. */
export async function stepUp(subject: string, code: string, purpose: string) {
  const a = await account("subject", subject);
  if (!a || a.disabled || !/^\d{6}$/.test(code)) return { status: "invalid" as const };
  const method = await checkSecondFactor(a, code);
  if (method !== "totp" && method !== "demo") return { status: "invalid" as const };
  const token = await sign({ typ: "stepup", sub: subject, purpose, amr: [method === "demo" ? "demo" : "otp"] }, 60, await forgedMode());
  return { status: "ok" as const, stepup_token: token };
}

export async function resetMfa(subject: string) {
  const r = await db.query(
    `UPDATE idp.accounts SET mfa_enabled = false, mfa_secret_enc = NULL, mfa_pending_enc = NULL, recovery_hashes = '[]'::jsonb, last_totp_step = 0
      WHERE subject = $1 RETURNING subject`,
    [subject],
  );
  return r.length === 1;
}

export async function directory() {
  return db.query<{ subject: string; username: string; display_name: string; roles: string[]; mfa_enabled: boolean; last_login_at: string | null }>(
    "SELECT subject, username, display_name, roles, mfa_enabled, last_login_at FROM idp.accounts ORDER BY subject",
  );
}

/* Client authentication between gateway and IdP (shared client secret, like an OIDC confidential client). */
export const idpClientSecret = () => deriveKey("idp:client-secret").toString("hex");
export const idpControlSecret = () => deriveKey("idp:control-secret").toString("hex");
