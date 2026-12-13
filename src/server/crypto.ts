import "server-only";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { deriveKey } from "./config";

/* ---------- Passwords: scrypt (memory-hard), per-hash random salt, constant-time compare ---------- */
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

function scryptAsync(pw: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number }) {
  return new Promise<Buffer>((res, rej) =>
    scrypt(pw, salt, keylen, { ...opts, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))),
  );
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const k = await scryptAsync(pw, salt, SCRYPT.keylen, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${k.toString("base64")}`;
}

/** A valid-format hash of a random password: verifying against it costs the same as a real account (no user enumeration by timing). */
let dummy: Promise<string> | null = null;
export function dummyHash() {
  dummy ??= hashPassword(randomBytes(18).toString("base64"));
  return dummy;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, N, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, "base64");
  const k = await scryptAsync(pw, Buffer.from(salt, "base64"), expected.length, { N: +N, r: +r, p: +p });
  return k.length === expected.length && timingSafeEqual(k, expected);
}

/* ---------- Field encryption at rest: AES-256-GCM (authenticated), key from HKDF (T09) ---------- */
export function encrypt(plain: string, purpose = "data:field-encryption"): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", deriveKey(purpose), iv, { authTagLength: 16 });
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${ct.toString("base64url")}.${c.getAuthTag().toString("base64url")}`;
}

export function decrypt(token: string, purpose = "data:field-encryption"): string {
  const [v, iv, ct, tag] = token.split(".");
  if (v !== "v1" || !iv || !ct || !tag) throw new Error("bad ciphertext");
  const authTag = Buffer.from(tag, "base64url");
  // D08 (Semgrep gcm-no-tag-length): pin the tag length so a truncated tag can never be accepted.
  if (authTag.length !== 16) throw new Error("bad ciphertext");
  const d = createDecipheriv("aes-256-gcm", deriveKey(purpose), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  d.setAuthTag(authTag);
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

export function hmacHex(purpose: string, data: string): string {
  return createHmac("sha256", deriveKey(purpose)).update(data).digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}

export const randomId = (bytes = 16) => randomBytes(bytes).toString("hex");
