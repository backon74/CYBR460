import { describe, expect, it } from "vitest";
import { encrypt, decrypt, hashPassword, verifyPassword } from "@/server/crypto";

describe("TC40 field encryption (regression for D08, Semgrep gcm-no-tag-length)", () => {
  it("round-trips and binds the purpose label", () => {
    const c = encrypt("+973 3300 0000");
    expect(decrypt(c)).toBe("+973 3300 0000");
    expect(() => decrypt(c, "idp:totp-secrets")).toThrow();
  });
  it("rejects a ciphertext whose authentication tag was truncated", () => {
    const [v, iv, ct, tag] = encrypt("secret").split(".");
    const short = Buffer.from(tag, "base64url").subarray(0, 4).toString("base64url");
    expect(() => decrypt([v, iv, ct, short].join("."))).toThrow();
  });
  it("rejects a modified ciphertext", () => {
    const [v, iv, ct, tag] = encrypt("secret").split(".");
    const flipped = Buffer.from(ct, "base64url");
    flipped[0] ^= 1;
    expect(() => decrypt([v, iv, flipped.toString("base64url"), tag].join("."))).toThrow();
  });
  it("scrypt hashes are salted and verify in constant time", async () => {
    const a = await hashPassword("pw-1"), b = await hashPassword("pw-1");
    expect(a).not.toBe(b);
    expect(await verifyPassword("pw-1", a)).toBe(true);
    expect(await verifyPassword("pw-2", a)).toBe(false);
  });
});
