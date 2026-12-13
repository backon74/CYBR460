// Minimal HTTP client for the probe and smoke scripts: cookie jar, CSRF header, TOTP.
import { createHmac } from "node:crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function b32decode(s) {
  let bits = 0, v = 0; const out = [];
  for (const ch of s.replace(/\s|=/g, "").toUpperCase()) { v = (v << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export function totp(secretB32, offsetSteps = 0) {
  const step = BigInt(Math.floor(Date.now() / 30000) + offsetSteps);
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(step);
  const h = createHmac("sha1", b32decode(secretB32)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0");
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits for the next 30-second TOTP window so a code is never reused (the IdP blocks replays). */
export async function nextWindow() { await sleep(30000 - (Date.now() % 30000) + 300); }

export class Client {
  constructor(base) { this.base = base.replace(/\/$/, ""); this.jar = new Map(); }
  async req(path, { method = "GET", body, headers = {}, raw = false, csrf = true } = {}) {
    const h = { ...headers };
    if (this.jar.size) h.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (body !== undefined && !raw) h["content-type"] = "application/json";
    if (csrf && method !== "GET") h["x-requested-with"] = "atrium-ui";
    const res = await fetch(this.base + path, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), redirect: "manual" });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i); const v = kv.slice(i + 1);
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c) || v === "") this.jar.delete(k); else this.jar.set(k, v);
    }
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, headers: res.headers };
  }
  /** Full sign-in. If the account has no MFA yet, enrolls it and returns the new secret. */
  async login(username, password, secret) {
    const r = await this.req("/api/auth/login", { method: "POST", body: { username, password } });
    if (r.status !== 200) return { ok: false, r };
    if (r.json.next === "enroll") {
      const e = await this.req("/api/auth/mfa/enroll");
      const s = e.json.secret.replace(/\s/g, "");
      const c = await this.req("/api/auth/mfa/enroll", { method: "POST", body: { code: totp(s) } });
      return { ok: c.status === 200, secret: s, recovery: c.json?.recoveryCodes, r: c };
    }
    const v = await this.req("/api/auth/mfa", { method: "POST", body: { code: totp(secret) } });
    if (v.status === 401 && v.json?.error === "invalid_code") {
      await nextWindow();
      const v2 = await this.req("/api/auth/mfa", { method: "POST", body: { code: totp(secret) } });
      return { ok: v2.status === 200, secret, r: v2 };
    }
    return { ok: v.status === 200, secret, r: v };
  }
}
