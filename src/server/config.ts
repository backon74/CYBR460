import "server-only";
import { createPrivateKey, createPublicKey, hkdfSync, KeyObject } from "node:crypto";

/**
 * Key hierarchy (SR04, SR05, SR10, T09).
 * One root secret (APP_MASTER_SECRET) never used directly; HKDF-SHA256 derives a separate
 * key per purpose, so compromise of one derived key does not reveal another.
 */
const DEV_FALLBACK = "d3v-only-not-a-secret-0000000000000000000000000000000000000000000";

function rootSecret(): Buffer {
  const raw = process.env.APP_MASTER_SECRET;
  if (!raw || raw.length < 32) {
    if (process.env.NODE_ENV === "production" && process.env.VERCEL) {
      throw new Error("APP_MASTER_SECRET must be set (64 hex chars)");
    }
    return Buffer.from(DEV_FALLBACK);
  }
  return Buffer.from(raw);
}

const cache = new Map<string, Buffer>();
export function deriveKey(label: string, length = 32): Buffer {
  const k = `${label}:${length}`;
  let v = cache.get(k);
  if (!v) {
    v = Buffer.from(hkdfSync("sha256", rootSecret(), Buffer.from("atrium-sra-v1"), Buffer.from(label), length));
    cache.set(k, v);
  }
  return v;
}

/** Ed25519 signing key of the simulated identity provider, derived under its own label. */
let idpKeys: { priv: KeyObject; pub: KeyObject } | null = null;
export function idpSigningKeys() {
  if (!idpKeys) {
    const seed = deriveKey("idp:ed25519-signing");
    // PKCS#8 DER prefix for an Ed25519 private key followed by the 32-byte seed.
    const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
    const priv = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
    idpKeys = { priv, pub: createPublicKey(priv) };
  }
  return idpKeys;
}

export const SESSION_TTL_S = 900; // SR05: 15-minute maximum token lifetime
export const MFA_PENDING_TTL_S = 300;
export const SERVICE_TOKEN_TTL_S = 60; // SR10
export const IDP_ISSUER = "atrium-idp";
export const GATEWAY_AUDIENCE = "atrium-gateway";
export const SESSION_COOKIE = "__Host-sra_session";
export const MFA_COOKIE = "__Host-sra_mfa";
export const CSRF_HEADER_VALUE = "atrium-ui";

/** Where the gateway reaches the simulated IdP. Never derived from the request Host header (SSRF / host-header injection). */
export function idpBaseUrl(): string {
  if (process.env.IDP_BASE_URL) return process.env.IDP_BASE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL && process.env.VERCEL_ENV === "production")
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return `http://localhost:${process.env.PORT ?? 3000}`;
}

/** Shared initial password of the synthetic demo accounts (residual risk R12: weak by request, demo only). */
export function demoPassword(): string {
  return process.env.DEMO_PASSWORD || "password";
}

/**
 * Demo concession (R16): while enabled, the fixed code 000000 is accepted wherever an authenticator code
 * is asked for, so a visitor without an authenticator app can still walk through the flows. Real codes
 * keep working, and every use is written to the audit log as method "demo_code".
 * Set DEMO_MFA_BYPASS=off to turn it off.
 */
export const DEMO_MFA_CODE = "000000";
export function demoMfaBypass(): boolean {
  return (process.env.DEMO_MFA_BYPASS ?? "on").toLowerCase() !== "off";
}
