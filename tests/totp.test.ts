import { describe, expect, it } from "vitest";
import { hotp, verifyTotp, base32Encode, base32Decode } from "@/server/totp";

describe("TC33 TOTP implementation against RFC 6238 Appendix B", () => {
  const secret = Buffer.from("12345678901234567890");
  const vectors: [number, string][] = [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"]];
  for (const [t, code] of vectors)
    it(`T=${t}`, () => expect(hotp(secret, BigInt(Math.floor(t / 30)), 8)).toBe(code));
  it("accepts one step of drift, refuses two, and refuses steps at or before the last one used", () => {
    const now = 1_700_000_000_000;
    const step = BigInt(Math.floor(now / 30000));
    const at = (s: bigint) => hotp(secret, s);
    expect(verifyTotp(secret, at(step), 0n, now)).toBe(step);
    expect(verifyTotp(secret, at(step - 1n), 0n, now)).toBe(step - 1n);
    expect(verifyTotp(secret, at(step - 2n), 0n, now)).toBeNull();
    expect(verifyTotp(secret, at(step), step, now)).toBeNull();
    expect(verifyTotp(secret, "12a456", 0n, now)).toBeNull();
  });
  it("base32 round-trips", () => {
    const b = Buffer.from("atrium secret 20 byt");
    expect(base32Decode(base32Encode(b))).toEqual(b);
  });
});

import { remainingPlan, BLOCKS, nextTerm } from "@/lib/catalog";
describe("TC44 graduation plan handles any number of retakes (regression for D12)", () => {
  it("packs remaining courses five per term with real term names", () => {
    const passed = new Set<string>();
    const plan = remainingPlan(passed, new Set(BLOCKS[6]));
    expect(plan.length).toBe(7);
    expect(plan.every((t) => /^(Spring|Fall) 20\d\d$/.test(t.term) && t.courses.length <= 5)).toBe(true);
    expect(plan[0].term).toBe("Spring 2027");
    expect(nextTerm("Spring 2027")).toBe("Fall 2027");
  });
});
