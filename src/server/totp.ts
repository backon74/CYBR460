import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * RFC 4226 (HOTP) / RFC 6238 (TOTP), implemented in ~40 lines on Node's crypto so the
 * second factor has no third-party dependency to audit. Verified against the RFC 6238
 * Appendix B test vectors in tests/totp.test.ts.
 */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.replace(/=+$/, "").toUpperCase();
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("invalid base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function hotp(secret: Buffer, counter: bigint, digits = 6, algo = "sha1"): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(counter);
  const h = createHmac(algo, secret).update(msg).digest();
  const off = h[h.length - 1] & 0xf;
  const code = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(code % 10 ** digits).padStart(digits, "0");
}

export const STEP_SECONDS = 30;
export const currentStep = (nowMs = Date.now()) => BigInt(Math.floor(nowMs / 1000 / STEP_SECONDS));

/**
 * Accepts the current step and one step either side (clock drift), but only steps strictly
 * newer than lastUsedStep, so a captured code cannot be replayed (RFC 6238 §5.2).
 * Returns the matched step or null.
 */
export function verifyTotp(secret: Buffer, code: string, lastUsedStep: bigint, nowMs = Date.now()): bigint | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = currentStep(nowMs);
  for (const step of [now - 1n, now, now + 1n]) {
    if (step <= lastUsedStep) continue;
    const expected = Buffer.from(hotp(secret, step));
    if (timingSafeEqual(expected, Buffer.from(code))) return step;
  }
  return null;
}

export const newTotpSecret = () => randomBytes(20); // 160-bit, RFC 4226 recommendation

export function otpauthUri(secretB32: string, account: string, issuer = "Atrium SRA") {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
