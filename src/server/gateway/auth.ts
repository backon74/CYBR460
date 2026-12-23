import "server-only";
import { cookies } from "next/headers";
import QRCode from "qrcode";
import { callIdp, verifyIssued, IdpUnavailableError } from "./idpClient";
import { failures, record, USER_LIMIT, IP_LIMIT, MFA_LIMIT } from "./ratelimit";
import { revoke } from "./session";
import { AppError } from "../errors";
import { emitSoft, emit } from "../audit";
import { MFA_COOKIE, SESSION_COOKIE, SESSION_TTL_S, MFA_PENDING_TTL_S } from "../config";
import type { Gw } from "./http";
import { LoginBody, MfaBody, EnrollConfirmBody } from "../validation";

const cookieOpts = (maxAge: number) => ({ httpOnly: true, secure: true, sameSite: "strict" as const, path: "/", maxAge });

async function auditAs(g: Gw, actor: { id: string; roles: string[] }, ev: Parameters<typeof emitSoft>[1]) {
  const ctx = await g.to("audit");
  return emitSoft({ ...ctx, actor }, ev);
}

async function idpFailure(g: Gw, e: unknown, stage: string): Promise<never> {
  if (e instanceof IdpUnavailableError)
    await auditAs(g, { id: "anonymous", roles: [] }, { action: "auth.idp_unavailable", outcome: "error", details: { stage, reason: e.reason } });
  throw e;
}

export async function login(g: Gw) {
  const { username, password } = await g.body(LoginBody);
  const anon = { id: "anonymous", roles: [] };
  if ((await failures(`ip:${g.ip}`)) >= IP_LIMIT) {
    await auditAs(g, anon, { action: "auth.throttled", outcome: "denied", details: { scope: "ip" } });
    throw new AppError(429, "too_many_attempts", "Too many sign-in attempts from this network. Wait 5 minutes and try again.");
  }
  if ((await failures(`user:${username}`)) >= USER_LIMIT) {
    await auditAs(g, anon, { action: "auth.locked", outcome: "denied", details: { username } });
    throw new AppError(429, "too_many_attempts", "Too many attempts for this username. Wait 5 minutes and try again.");
  }
  let r: { status: string; mfa_token?: string; subject?: string };
  try {
    r = await callIdp("authenticate", { username, password });
  } catch (e) {
    return idpFailure(g, e, "password");
  }
  if (r.status !== "mfa_required" && r.status !== "mfa_enroll") {
    await record(`user:${username}`, false);
    await record(`ip:${g.ip}`, false);
    await auditAs(g, anon, { action: "auth.failure", outcome: "failure", details: { username, stage: "password" } });
    throw new AppError(401, "invalid_credentials", "Username or password is incorrect.");
  }
  let p;
  try {
    p = await verifyIssued(String(r.mfa_token), "mfa");
  } catch (e) {
    return idpFailure(g, e, "password");
  }
  (await cookies()).set(MFA_COOKIE, String(r.mfa_token), cookieOpts(MFA_PENDING_TTL_S));
  await auditAs(g, { id: String(p.sub), roles: [] }, { action: "auth.password_ok", outcome: "success", details: { username } });
  return { next: r.status === "mfa_required" ? "verify" : "enroll" };
}

async function pendingMfa(g: Gw, stage: "verify" | "enroll") {
  const token = (await cookies()).get(MFA_COOKIE)?.value;
  if (!token) throw new AppError(401, "mfa_expired", "Your sign-in attempt expired. Enter your username and password again.");
  let p;
  try {
    p = await verifyIssued(token, "mfa");
  } catch (e) {
    return idpFailure(g, e, "mfa");
  }
  if (p.stage !== stage) throw new AppError(409, "wrong_stage", "Start sign-in again.");
  if ((await failures(`mfa:${p.sub}`)) >= MFA_LIMIT) {
    (await cookies()).delete(MFA_COOKIE);
    throw new AppError(429, "too_many_attempts", "Too many incorrect codes. Wait 5 minutes and sign in again.");
  }
  return { token, sub: String(p.sub), username: String(p.username ?? "") };
}

async function startSession(g: Gw, sessionToken: string, username: string, method: string) {
  let s;
  try {
    s = await verifyIssued(sessionToken, "session");
  } catch (e) {
    return idpFailure(g, e, "session");
  }
  const jar = await cookies();
  jar.set(SESSION_COOKIE, sessionToken, cookieOpts(SESSION_TTL_S));
  jar.delete(MFA_COOKIE);
  await record(`user:${username}`, true);
  await record(`mfa:${s.sub}`, true);
  await auditAs(g, { id: String(s.sub), roles: s.roles as string[] }, { action: "auth.success", outcome: "success", details: { username, method } });
  return s;
}

export async function verifyMfa(g: Gw) {
  const { code } = await g.body(MfaBody);
  const pending = await pendingMfa(g, "verify");
  let r: { status: string; session_token?: string; method?: string; recovery_left?: number };
  try {
    r = await callIdp("verify", { mfa_token: pending.token, code });
  } catch (e) {
    return idpFailure(g, e, "mfa");
  }
  if (r.status !== "ok") {
    await record(`mfa:${pending.sub}`, false);
    await auditAs(g, { id: pending.sub, roles: [] }, { action: "auth.mfa_failure", outcome: "failure", details: { username: pending.username } });
    throw new AppError(401, "invalid_code", "That code didn't match. Codes change every 30 seconds — enter the newest one.");
  }
  await startSession(g, String(r.session_token), pending.username, String(r.method));
  return { ok: true, recoveryLeft: r.recovery_left };
}

export async function enrollStart(g: Gw) {
  const pending = await pendingMfa(g, "enroll");
  let r: { secret?: string; uri?: string };
  try {
    r = await callIdp("enroll-start", { mfa_token: pending.token });
  } catch (e) {
    return idpFailure(g, e, "enroll");
  }
  if (!r.secret || !r.uri) throw new AppError(409, "wrong_stage", "Start sign-in again.");
  const svg = await QRCode.toString(r.uri, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#13294Bff", light: "#00000000" } });
  return {
    qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
    secret: r.secret.match(/.{1,4}/g)!.join(" "),
    account: pending.username,
  };
}

export async function enrollConfirm(g: Gw) {
  const { code } = await g.body(EnrollConfirmBody);
  const pending = await pendingMfa(g, "enroll");
  let r: { status: string; session_token?: string; recovery_codes?: string[]; method?: string };
  try {
    r = await callIdp("enroll-confirm", { mfa_token: pending.token, code });
  } catch (e) {
    return idpFailure(g, e, "enroll");
  }
  if (r.status !== "ok") {
    await record(`mfa:${pending.sub}`, false);
    throw new AppError(401, "invalid_code", "That code didn't match. Check the time on your phone is set automatically, then enter the newest code.");
  }
  await auditAs(g, { id: pending.sub, roles: [] }, { action: "auth.mfa_enrolled", outcome: "success", details: { username: pending.username } });
  await startSession(g, String(r.session_token), pending.username, r.method ?? "totp");
  return { ok: true, recoveryCodes: r.recovery_codes };
}

export async function logout(g: Gw) {
  if (g.session) {
    await revoke(g.session.jti, g.session.exp);
    await emitSoft(await g.to("audit"), { action: "auth.logout", outcome: "success" });
  }
  (await cookies()).delete(SESSION_COOKIE);
  return { ok: true };
}

/** Step-up authentication for privileged actions: the IdP must confirm a fresh TOTP code. */
export async function requireStepUp(g: Gw, code: string, purpose: string) {
  // Same limit as sign-in codes, so a stolen session can't be used to guess the code (SR11, D13).
  const bucket = `stepup:${g.session!.sub}`;
  if ((await failures(bucket)) >= MFA_LIMIT) {
    await emitSoft(await g.to("audit"), { action: "auth.stepup_locked", outcome: "denied", details: { purpose } });
    throw new AppError(429, "too_many_attempts", "Too many incorrect codes. Wait 5 minutes and try again.");
  }
  let r: { status: string; stepup_token?: string };
  try {
    r = await callIdp("stepup", { subject: g.session!.sub, code, purpose });
  } catch (e) {
    return idpFailure(g, e, "stepup");
  }
  if (r.status !== "ok") {
    await record(bucket, false);
    await emitSoft(await g.to("audit"), { action: "auth.stepup_failure", outcome: "failure", details: { purpose } });
    throw new AppError(401, "invalid_code", "That authenticator code didn't match. Enter the newest code to confirm.");
  }
  const p = await verifyIssued(String(r.stepup_token), "stepup");
  if (p.sub !== g.session!.sub || p.purpose !== purpose) throw new AppError(401, "invalid_code", "Confirmation failed. Try again.");
  await record(bucket, true);
  await emit(await g.to("audit"), { action: "auth.stepup", outcome: "success", details: { purpose, method: (p.amr as string[])?.includes("demo") ? "demo_code" : "totp" } }).catch(() => undefined);
}
