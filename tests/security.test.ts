/**
 * Security test suite. Test IDs (TCxx) and requirement IDs (SRxx) match the report's test plan
 * and traceability matrix. Every case runs the real gateway, services, IdP and database triggers.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { SignJWT, generateKeyPair } from "jose";
import { TC, PW, codeFor, secrets, BASE, dispatch } from "./harness";
import { db } from "@/server/db";
import { seed } from "@/server/seed";
import { checkToken } from "@/server/gateway/session";
import { mintServiceToken, ServiceAuthError } from "@/server/svc";
import { getRecord, applyCorrection } from "@/server/records";
import { decideCorrection } from "@/server/correction";
import { verifyChain, emit } from "@/server/audit";
import { idpSigningKeys } from "@/server/config";
import { setFault, clearFault } from "@/server/faults";

const enr = (sid: string, code: string, _order?: number) => createHash("sha256").update(`${sid}:${code}`).digest("hex").slice(0, 24);
const actor = (id: string, roles: string[]) => ({ id, roles });
const ctxAs = async (caller: Parameters<typeof mintServiceToken>[0], receiver: Parameters<typeof mintServiceToken>[1], id: string, roles: string[]) =>
  ({ svc: await mintServiceToken(caller, receiver), requestId: "test", actor: actor(id, roles) });
const grade = async (id: string) => (await db.query<{ grade: string }>("SELECT grade FROM records.enrollments WHERE id = $1", [id]))[0].grade;
const events = (action: string) => db.query<{ actor: string; details: Record<string, unknown>; target: string }>("SELECT actor, details, target FROM audit.events WHERE action = $1", [action]);

let student: TC, advisor: TC, registrar: TC, auditor: TC, dual: TC;

beforeAll(async () => {
  await seed();
  student = new TC("198.51.100.1");
  advisor = new TC("198.51.100.2");
  registrar = new TC("198.51.100.3");
  auditor = new TC("198.51.100.4");
  dual = new TC("198.51.100.5");
  for (const [c, u] of [[student, "wasan.test"], [advisor, "syeda.advisor"], [registrar, "hamza.test"], [auditor, "hana.test"], [dual, "omar.test"]] as const)
    expect((await c.login(u)).status).toBe(200);
});

describe("SR01 / SR02 record-level authorization", () => {
  it("TC01 student reads own record", async () => {
    const r = await student.req("/api/students/S24000162/record");
    expect(r.status).toBe(200);
    expect(r.json.profile.id).toBe("S24000162");
  });
  it("TC02 student changes the ID to another student's record: 403, nothing leaked, denial logged", async () => {
    const before = (await events("authz.denied")).length;
    const r = await student.req("/api/students/F23000412/record");
    expect(r.status).toBe(403);
    expect(r.text).not.toMatch(/Ghadah|F23000412|grade|enrollments/i);
    expect((await events("authz.denied")).length).toBe(before + 1);
    // A non-existent student gets the identical response (no existence oracle).
    const ghost = await student.req("/api/students/F23009999/record");
    expect(ghost.status).toBe(403);
    expect({ ...ghost.json, requestId: 0 }).toEqual({ ...r.json, requestId: 0 });
  });
  it("TC03 assigned advisor allowed, unassigned advisor denied", async () => {
    expect((await advisor.req("/api/students/S24000162/record")).status).toBe(200);
    expect((await advisor.req("/api/students/F23000978/record")).status).toBe(403);
  });
  it("TC04 revoking the assignment ends access and makes a pending approval stale", async () => {
    const g0 = await grade(enr("F23000845", "COSC125", 1));
    const sub = await advisor.req("/api/corrections", { body: { enrollmentId: enr("F23000845", "COSC125", 1), expectedCurrentGrade: g0, proposedGrade: g0 === "A" ? "B" : "A", justification: "Re-mark of the final project confirmed by the instructor." } });
    expect(sub.status).toBe(200);
    expect((await registrar.req("/api/assignments", { body: { advisorId: "ADV201", studentId: "F23000845", active: false } })).status).toBe(200);
    expect((await advisor.req("/api/students/F23000845/record")).status).toBe(403);
    const before = await grade(enr("F23000845", "COSC125", 1));
    const d = await registrar.req(`/api/corrections/${sub.json.id}/decision`, { body: { decision: "approve", code: codeFor("hamza.test") } });
    expect(d.status).toBe(409);
    expect(await grade(enr("F23000845", "COSC125", 1))).toBe(before);
    await registrar.req("/api/assignments", { body: { advisorId: "ADV201", studentId: "F23000845", active: true } });
  });
});

describe("SR03 / SR08 correction workflow", () => {
  it("TC05 advisor cannot approve: denied at the gateway and again at the PDP when the gateway is bypassed", async () => {
    const [c] = await db.query<{ id: string }>("SELECT id FROM correction.requests WHERE student_id = 'F23000633' AND status = 'pending'");
    expect((await advisor.req(`/api/corrections/${c.id}/decision`, { body: { decision: "approve", code: "123456" } })).status).toBe(403);
    await expect(decideCorrection(await ctxAs("gateway", "correction", "ADV201", ["advisor"]), c.id, "approve")).rejects.toMatchObject({ status: 403 });
  });
  it("TC06 a dual-role user cannot approve their own request (separation of duties)", async () => {
    const [c] = await db.query<{ id: string }>("SELECT id FROM correction.requests WHERE requested_by = 'ADV202' AND status = 'pending'");
    const r = await dual.req(`/api/corrections/${c.id}/decision`, { body: { decision: "approve", code: codeFor("omar.test") } });
    expect(r.status).toBe(403);
    expect(r.json.error).toBe("separation_of_duties");
  });
  it("TC07 a rejected request leaves the grade unchanged and keeps the history", async () => {
    const id = enr("S24000587", "MATH203", 1);
    const g = await grade(id);
    const sub = await advisor.req("/api/corrections", { body: { enrollmentId: id, expectedCurrentGrade: g, proposedGrade: g === "A" ? "B" : "A", justification: "Student believes a question was mis-marked in the final." } });
    const d = await registrar.req(`/api/corrections/${sub.json.id}/decision`, { body: { decision: "reject", reason: "Re-mark did not change the total.", code: codeFor("hamza.test") } });
    expect(d.status).toBe(200);
    expect(await grade(id)).toBe(g);
    const [row] = await db.query<{ status: string; decision_reason: string }>("SELECT status, decision_reason FROM correction.requests WHERE id = $1", [sub.json.id]);
    expect(row).toEqual({ status: "rejected", decision_reason: "Re-mark did not change the total." });
  });
  it("TC08 an unassigned advisor cannot propose a correction; the student comes from the record, not the client", async () => {
    const r = await advisor.req("/api/corrections", { body: { enrollmentId: enr("S24000294", "COSC125", 1), expectedCurrentGrade: "A", proposedGrade: "B", justification: "Attempt to correct a student who is not assigned to me." } });
    expect([403, 409]).toContain(r.status);
    const extra = await advisor.req("/api/corrections", { body: { enrollmentId: enr("S24000294", "COSC125", 1), studentId: "S24000162", expectedCurrentGrade: "A", proposedGrade: "B", justification: "Mass-assignment attempt with an extra studentId field." } });
    expect(extra.status).toBe(422);
  });
  it("TC09 a student gets 403 on every staff route", async () => {
    for (const p of ["/api/advisees", "/api/corrections/queue", "/api/corrections/mine", "/api/assignments", "/api/audit/events", "/api/audit/alerts", "/api/ops/faults", "/api/users"])
      expect((await student.req(p)).status, p).toBe(403);
  });
});

describe("SR10 service-to-service authentication", () => {
  it("TC10 internal services reject missing, wrong-audience and non-allow-listed callers", async () => {
    await expect(getRecord({ svc: "", requestId: "t", actor: actor("S24000162", ["student"]) }, "S24000162")).rejects.toBeInstanceOf(ServiceAuthError);
    await expect(getRecord(await ctxAs("gateway", "audit", "S24000162", ["student"]), "S24000162")).rejects.toBeInstanceOf(ServiceAuthError);
    await expect(getRecord(await ctxAs("identity", "records", "S24000162", ["student"]), "S24000162")).rejects.toBeInstanceOf(ServiceAuthError);
    // The grade-writing operation accepts the correction service only, even with a valid gateway token.
    await expect(applyCorrection(await ctxAs("gateway", "records", "REG301", ["registrar"]), { correctionId: "x", enrollmentId: "y", oldGrade: "A", newGrade: "B", requestedBy: "ADV201" })).rejects.toBeInstanceOf(ServiceAuthError);
  });
});

describe("SR05 tokens, sessions and login throttling", () => {
  it("TC11 a freshly issued session token lives exactly 900 s and carries MFA", async () => {
    const r = await checkToken(student.jar.get("__Host-sra_session"));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.session.amr).toEqual(["pwd", "otp"]);
    const p = JSON.parse(Buffer.from(student.jar.get("__Host-sra_session")!.split(".")[1], "base64url").toString());
    expect(p.exp - p.iat).toBe(900);
  });
  it("TC12 missing, oversized, altered, expired, forged and alg:none tokens are rejected with distinct reasons", async () => {
    const good = student.jar.get("__Host-sra_session")!;
    expect((await checkToken(undefined)).ok).toBe(false);
    expect(await checkToken("x".repeat(5000))).toEqual({ ok: false, reason: "token_oversized" });
    const [h, p, s] = good.split(".");
    const tampered = JSON.parse(Buffer.from(p, "base64url").toString());
    tampered.roles = ["registrar"];
    expect(await checkToken(`${h}.${Buffer.from(JSON.stringify(tampered)).toString("base64url")}.${s}`)).toEqual({ ok: false, reason: "token_bad_signature" });
    const { privateKey } = await generateKeyPair("EdDSA");
    const forged = await new SignJWT({ typ: "session", roles: ["registrar"], amr: ["pwd", "otp"] }).setProtectedHeader({ alg: "EdDSA", kid: "sras-idp-1" }).setIssuer("sras-idp").setAudience("sras-gateway").setSubject("REG301").setJti("f").setIssuedAt().setExpirationTime("10m").sign(privateKey);
    expect((await checkToken(forged)).ok).toBe(false);
    const expired = await new SignJWT({ typ: "session", roles: ["student"], amr: ["pwd", "otp"] }).setProtectedHeader({ alg: "EdDSA", kid: "sras-idp-1" }).setIssuer("sras-idp").setAudience("sras-gateway").setSubject("S24000162").setJti("e").setIssuedAt(Math.floor(Date.now() / 1000) - 2000).setExpirationTime(Math.floor(Date.now() / 1000) - 1000).sign(idpSigningKeys().priv);
    expect(await checkToken(expired)).toEqual({ ok: false, reason: "token_expired" });
    const none = `${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${p}.`;
    expect((await checkToken(none)).ok).toBe(false);
  });
  it("TC13 five wrong passwords lock the username; the right password is then refused too; unknown usernames behave identically", async () => {
    const c = new TC("192.0.2.77");
    for (let i = 0; i < 5; i++) expect((await c.req("/api/auth/login", { body: { username: "zain.test", password: "wrong-password" } })).status).toBe(401);
    expect((await c.req("/api/auth/login", { body: { username: "zain.test", password: PW } })).status).toBe(429);
    const u = new TC("192.0.2.78");
    for (let i = 0; i < 5; i++) expect((await u.req("/api/auth/login", { body: { username: "no.such.user", password: "x" } })).json.message).toBe("Username or password is incorrect.");
    expect((await u.req("/api/auth/login", { body: { username: "no.such.user", password: "x" } })).status).toBe(429);
  });
  it("TC14 logout revokes the token; cookie flags are HttpOnly, Secure, SameSite=Strict; writes without the CSRF header are refused", async () => {
    const c = new TC("198.51.100.20");
    await c.login("salman.test");
    const cookie = c.lastSet.get("__Host-sra_session");
    expect(cookie?.opts).toMatchObject({ httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: 900 });
    expect((await c.req("/api/advising", { body: { topic: "Test topic", message: "A question long enough to pass." }, csrf: false })).status).toBe(403);
    expect((await c.req("/api/advising", { body: { topic: "Test", message: "A question long enough." }, headers: { origin: "https://evil.example" } })).status).toBe(403);
    const token = c.jar.get("__Host-sra_session")!;
    expect((await c.req("/api/auth/logout", { method: "POST" })).status).toBe(200);
    const replay = new TC();
    replay.jar.set("__Host-sra_session", token);
    expect((await replay.req("/api/me")).status).toBe(401);
    expect(await checkToken(token)).toEqual({ ok: false, reason: "token_revoked" });
  });
});

describe("SR06 input validation and safe errors", () => {
  it("TC15 error bodies are generic: no stack trace, no echo of the input", async () => {
    const r = await advisor.req("/api/students/S24000162/notes", { body: { body: "<script>alert(1)</script>" } });
    expect(r.status).toBe(422);
    expect(r.text).not.toContain("script");
    expect(r.text).not.toMatch(/at \w+ \(|node_modules|stack/i);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
  it("TC16 malformed student, correction and enrollment IDs get 4xx, never 5xx", async () => {
    for (const p of ["/api/students/S24000162'%20OR%201=1--/record", "/api/students/..%2F..%2Fetc/record", "/api/students/S240001621/record"])
      expect((await advisor.req(p)).status).toBe(403);
    expect((await registrar.req("/api/corrections/not-a-hex-id/decision", { body: { decision: "approve", code: "000000" } })).status).toBe(422);
    expect((await advisor.req("/api/corrections", { body: { enrollmentId: "zz", expectedCurrentGrade: "A", proposedGrade: "B", justification: "x".repeat(30) } })).status).toBe(422);
  });
  it("TC17 wrong types, out-of-range values and oversized bodies are refused and nothing is stored", async () => {
    const n0 = (await db.query<{ n: string }>("SELECT count(*) AS n FROM correction.requests"))[0].n;
    expect((await advisor.req("/api/corrections", { body: { enrollmentId: enr("S24000162", "COSC125", 1), expectedCurrentGrade: "A", proposedGrade: "A++", justification: "Invalid grade value submitted for testing." } })).status).toBe(422);
    expect((await advisor.req("/api/corrections", { body: { enrollmentId: 42, expectedCurrentGrade: true, proposedGrade: [], justification: {} } })).status).toBe(422);
    expect((await advisor.req("/api/corrections", { raw: JSON.stringify({ justification: "x".repeat(20000) }) })).status).toBe(413);
    expect((await advisor.req("/api/corrections", { raw: "{not json" })).status).toBe(422);
    expect((await db.query<{ n: string }>("SELECT count(*) AS n FROM correction.requests"))[0].n).toBe(n0);
  });
  it("TC18 quote characters in permitted free text are stored as data with no SQL effect", async () => {
    const body = `Discussed O'Brien's "drop table" question; 1=1 -- not SQL`;
    expect((await advisor.req("/api/students/S24000162/notes", { body: { body } })).status).toBe(200);
    const [n] = await db.query<{ body: string }>("SELECT body FROM records.advising_notes WHERE body = $1", [body]);
    expect(n.body).toBe(body);
    expect((await db.query("SELECT 1 FROM records.advising_notes LIMIT 1")).length).toBe(1);
  });
});

describe("SR07 identity provider failure handling", () => {
  it("TC19 outage, timeout, malformed reply and forged token: 503, no session, no internals", async () => {
    for (const mode of ["outage", "timeout", "malformed", "forged"]) {
      await setFault("idp", mode, "test");
      const c = new TC(`192.0.2.${mode.length}`);
      const r = await c.req("/api/auth/login", { body: { username: "ali.test", password: PW } });
      expect(r.status, mode).toBe(503);
      expect(r.json.error).toBe("identity_unavailable");
      expect(c.jar.size, mode).toBe(0);
      expect(r.text).not.toMatch(/fetch|abort|timeout|signature|stack/i);
    }
    await clearFault("idp");
    expect((await events("auth.idp_unavailable")).map((e) => e.details.reason)).toEqual(expect.arrayContaining(["outage", "timeout", "malformed", "bad_signature"]));
  }, 40000);
  it("TC20 the failure-mode control endpoint refuses callers without the control secret", async () => {
    const r = await dispatch(new Request("http://idp.test/api/idp/control", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "outage", by: "attacker" }) }));
    expect(r.status).toBe(401);
    const r2 = await dispatch(new Request("http://idp.test/api/idp/authenticate", { method: "POST", headers: { "content-type": "application/json", "x-idp-client": "guess" }, body: JSON.stringify({ username: "syeda.advisor", password: PW }) }));
    expect(r2.status).toBe(401);
  });
});

describe("Fail closed when internal dependencies are down", () => {
  it("TC21 PDP outage: record reads are denied, never allowed", async () => {
    await setFault("pdp", "outage", "test");
    expect((await student.req("/api/students/S24000162/record")).status).toBe(403);
    await clearFault("pdp");
    expect((await student.req("/api/students/S24000162/record")).status).toBe(200);
  });
  it("TC22 audit outage: a correction submission is refused and voided; the grade is unchanged", async () => {
    const id = enr("S24000719", "MATH260", 2);
    const g = await grade(id);
    await setFault("audit", "outage", "test");
    const r = await advisor.req("/api/corrections", { body: { enrollmentId: id, expectedCurrentGrade: g, proposedGrade: g === "A" ? "B" : "A", justification: "Submitted while the audit service is unavailable." } });
    await clearFault("audit");
    expect(r.status).toBe(503);
    expect(await grade(id)).toBe(g);
    const rows = await db.query<{ status: string }>("SELECT status FROM correction.requests WHERE enrollment_id = $1", [id]);
    expect(rows.every((x) => x.status === "failed")).toBe(true);
  });
});

describe("SR04 / SR09 audit and anomaly detection", () => {
  it("TC23 login, denial, submission and decision produce events; no password, token or code is ever written", async () => {
    for (const a of ["auth.success", "authz.denied", "correction.submitted", "correction.rejected"]) expect((await events(a)).length, a).toBeGreaterThan(0);
    const all = await db.query<{ d: string }>("SELECT details::text AS d FROM audit.events");
    const blob = all.map((x) => x.d).join("\n");
    expect(blob).not.toContain(PW);
    expect(blob).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./);
    for (const s of secrets.values()) expect(blob).not.toContain(s);
  });
  it("TC24 synthetic timelines: 4 denials no alert; the 5th inside 10 minutes alerts; denials spread beyond the window do not", async () => {
    const c = new TC("198.51.100.30");
    await c.login("shahad.test");
    const alerts = () => db.query("SELECT 1 FROM audit.alerts WHERE actor = 'S24000587' AND rule = 'REPEATED_AUTHORIZATION_DENIALS'");
    for (let i = 0; i < 4; i++) await c.req("/api/advisees");
    expect((await alerts()).length).toBe(0);
    await c.req("/api/advisees");
    expect((await alerts()).length).toBe(1);
    // Synthetic timeline: six denials two and a half minutes apart never put five inside one 10-minute window.
    const ctx = await ctxAs("ops", "audit", "F23000845", ["student"]);
    const t0 = Date.now() - 3600_000;
    for (let i = 0; i < 6; i++)
      await emit(ctx, { action: "authz.denied", outcome: "denied", target: "advisees.list" }, { at: new Date(t0 + i * 150_000) });
    expect((await db.query("SELECT 1 FROM audit.alerts WHERE actor = 'F23000845' AND rule = 'REPEATED_AUTHORIZATION_DENIALS'")).length).toBe(0);
  });
  it("TC25 repeatedly requesting another student's record raises a HIGH alert and an escalation record on the 5th denial", async () => {
    const c = new TC("198.51.100.32");
    await c.login("ali.test");
    for (let i = 0; i < 5; i++) expect((await c.req("/api/students/F23000412/record")).status).toBe(403);
    const [a] = await db.query<{ id: string; severity: string; event_count: number }>("SELECT id, severity, event_count FROM audit.alerts WHERE actor = 'S24000294' AND rule = 'REPEATED_AUTHORIZATION_DENIALS'");
    expect(a.severity).toBe("HIGH");
    expect(a.event_count).toBe(5);
    expect((await db.query("SELECT 1 FROM audit.escalations WHERE alert_id = $1", [a.id])).length).toBe(1);
  });
  it("TC26 non-auditors cannot read audit events or alerts", async () => {
    for (const c of [student, advisor, registrar]) {
      expect((await c.req("/api/audit/events")).status).toBe(403);
      expect((await c.req("/api/audit/alerts")).status).toBe(403);
    }
    expect((await auditor.req("/api/audit/events")).status).toBe(200);
  });
  it("TC38 enumeration of three different students raises an alert below the SR09 threshold (closes PR2 risk R5)", async () => {
    const c = new TC("198.51.100.33");
    await c.login("isa.test");
    for (const t of ["F23000412", "S24000587", "F23000633"]) await c.req(`/api/students/${t}/record`);
    expect((await db.query("SELECT 1 FROM audit.alerts WHERE actor = 'F23000351' AND rule = 'RECORD_ENUMERATION'")).length).toBe(1);
    expect((await db.query("SELECT 1 FROM audit.alerts WHERE actor = 'F23000351' AND rule = 'REPEATED_AUTHORIZATION_DENIALS'")).length).toBe(0);
  });
});

describe("End-to-end, integrity and operations", () => {
  let approvedId = "";
  it("TC27 request, note, correction, step-up approval, student sees the change", async () => {
    expect((await student.req("/api/advising", { body: { topic: "Grade query", message: "Could my Ethical Hacking lab grade be reviewed?" } })).status).toBe(200);
    const req = (await advisor.req("/api/advising")).json as unknown as { id: string; topic: string }[];
    const mine = req.find((x) => x.topic === "Grade query")!;
    expect((await advisor.req(`/api/advising/${mine.id}/respond`, { body: { response: "Yes, I have raised a correction." } })).status).toBe(200);
    const id = enr("S24000162", "CYBR310", 1);
    const g = await grade(id);
    const to = g === "A" ? "A-" : "A";
    const sub = await advisor.req("/api/corrections", { body: { enrollmentId: id, expectedCurrentGrade: g, proposedGrade: to, justification: "Lab 3 was marked against the wrong rubric version." } });
    expect(sub.status).toBe(200);
    const bad = await registrar.req(`/api/corrections/${sub.json.id}/decision`, { body: { decision: "approve", code: "999999" } });
    expect(bad.status).toBe(401); // TC36: no valid step-up, nothing changes
    expect(await grade(id)).toBe(g);
    const ok = await registrar.req(`/api/corrections/${sub.json.id}/decision`, { body: { decision: "approve", code: codeFor("hamza.test") } });
    expect(ok.status).toBe(200);
    approvedId = String(sub.json.id);
    const rec = await student.req("/api/students/S24000162/record");
    expect(rec.json.enrollments.find((e: { id: string }) => e.id === id).grade).toBe(to);
    expect(rec.json.history.some((h: { correction_id: string }) => h.correction_id === approvedId)).toBe(true);
  });
  it("TC28 history keeps old/new value, requester, approver and time; replay and conflicting submissions get 409", async () => {
    const [h] = await db.query<Record<string, string>>("SELECT * FROM records.grade_history WHERE correction_id = $1", [approvedId]);
    expect(h).toMatchObject({ requested_by: "ADV201", approved_by: "REG301" });
    expect(h.old_grade).not.toBe(h.new_grade);
    expect(h.applied_at).toBeTruthy();
    expect((await registrar.req(`/api/corrections/${approvedId}/decision`, { body: { decision: "approve", code: codeFor("hamza.test") } })).status).toBe(409);
    const id = enr("S24000162", "PHIL201", 1);
    const g = await grade(id);
    const body = { enrollmentId: id, expectedCurrentGrade: g, proposedGrade: g === "A" ? "B" : "A", justification: "Two requests for the same course at once." };
    expect((await advisor.req("/api/corrections", { body })).status).toBe(200);
    expect((await advisor.req("/api/corrections", { body })).status).toBe(409);
    await expect(db.query("UPDATE records.grade_history SET new_grade = 'F' WHERE correction_id = $1", [approvedId])).rejects.toThrow(/immutable/);
  });
  it("TC29 ten parallel approvals of one request: exactly one succeeds and the grade changes once", async () => {
    const id = enr("F23000633", "CYBR320", 2);
    const [c] = await db.query<{ id: string }>("SELECT id FROM correction.requests WHERE enrollment_id = $1 AND status = 'pending'", [id]);
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, async () => decideCorrection(await ctxAs("gateway", "correction", "REG301", ["registrar"]), c.id, "approve")),
    );
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect(results.filter((r) => r.status === "rejected" && (r.reason as { status?: number }).status === 409).length).toBe(9);
    expect((await db.query("SELECT 1 FROM records.grade_history WHERE correction_id = $1", [c.id])).length).toBe(1);
    expect(await grade(id)).toBe("B+");
  });
  it("TC30 contact data, TOTP secrets and passwords are never stored in clear", async () => {
    const [s] = await db.query<{ phone_enc: string; personal_email_enc: string }>("SELECT phone_enc, personal_email_enc FROM records.students WHERE id = 'S24000162'");
    expect(s.phone_enc).toMatch(/^v1\./);
    expect(s.personal_email_enc).not.toContain("@");
    const [a] = await db.query<{ password_hash: string; mfa_secret_enc: string; recovery_hashes: string[] }>("SELECT password_hash, mfa_secret_enc, recovery_hashes FROM idp.accounts WHERE username = 'wasan.test'");
    expect(a.password_hash).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(a.mfa_secret_enc).toMatch(/^v1\./);
    expect(a.mfa_secret_enc).not.toContain(secrets.get("wasan.test"));
    expect(a.recovery_hashes.every((h) => /^[a-f0-9]{64}$/.test(h))).toBe(true);
  });
  it("TC31 operational: 60 authorised record reads, p95 under 1000 ms", async () => {
    const times: number[] = [];
    for (let i = 0; i < 60; i++) {
      const t = performance.now();
      expect((await advisor.req("/api/students/S24000162/record")).status).toBe(200);
      times.push(performance.now() - t);
    }
    times.sort((x, y) => x - y);
    const p95 = times[Math.floor(times.length * 0.95)];
    console.log(`TC31 p50=${times[30].toFixed(1)}ms p95=${p95.toFixed(1)}ms`);
    expect(p95).toBeLessThan(1000);
  });
  it("TC32 audit rows cannot be edited or deleted; a real edit (with triggers forcibly disabled) is detected by /verify", async () => {
    await expect(db.query("UPDATE audit.events SET outcome = 'success' WHERE seq = 1")).rejects.toThrow(/append-only/);
    await expect(db.query("DELETE FROM audit.events WHERE seq = 1")).rejects.toThrow(/append-only/);
    expect((await auditor.req("/api/audit/integrity", { body: { seq: 2 } })).json.blocked).toBe(true);
    const ok = await auditor.req("/api/audit/verify", { body: {} });
    expect(ok.json.ok).toBe(true);
    const sim = await auditor.req("/api/audit/verify", { body: { simulateTamperSeq: 5 } });
    expect(sim.json).toMatchObject({ ok: false, brokenAt: 5, simulated: true });
    // An insider with database-owner rights disables the trigger and edits a row: the chain still exposes it.
    await db.query("ALTER TABLE audit.events DISABLE TRIGGER events_append_only");
    await db.query("UPDATE audit.events SET details = '{\"username\":\"someone-else\"}'::jsonb WHERE seq = 3");
    await db.query("ALTER TABLE audit.events ENABLE TRIGGER events_append_only");
    const ctx = await ctxAs("gateway", "audit", "AUD401", ["auditor"]);
    const broken = await verifyChain(ctx);
    expect(broken).toMatchObject({ ok: false, brokenAt: 3 });
  });
});

describe("MFA", () => {
  it("TC34 a TOTP code cannot be replayed", async () => {
    const c = new TC("198.51.100.40");
    expect((await c.req("/api/auth/login", { body: { username: "wasan.test", password: PW } })).status).toBe(200);
    const code = codeFor("wasan.test");
    const first = await c.req("/api/auth/mfa", { body: { code } });
    expect(first.status).toBe(200);
    const d = new TC("198.51.100.41");
    await d.req("/api/auth/login", { body: { username: "wasan.test", password: PW } });
    expect((await d.req("/api/auth/mfa", { body: { code } })).status).toBe(401);
  });
  it("TC35 a recovery code signs in once and only once", async () => {
    const fresh = new TC("198.51.100.42");
    await fresh.login("yousif.test");
    const rc = (fresh as unknown as { recovery: string[] }).recovery[0];
    const a = new TC("198.51.100.43");
    await a.req("/api/auth/login", { body: { username: "yousif.test", password: PW } });
    expect((await a.req("/api/auth/mfa", { body: { code: rc } })).status).toBe(200);
    const b = new TC("198.51.100.44");
    await b.req("/api/auth/login", { body: { username: "yousif.test", password: PW } });
    expect((await b.req("/api/auth/mfa", { body: { code: rc } })).status).toBe(401);
  });
  it("TC37 a session token without a second factor is refused by the gateway", async () => {
    const t = await new SignJWT({ typ: "session", roles: ["student"], amr: ["pwd"], name: "x" }).setProtectedHeader({ alg: "EdDSA", kid: "sras-idp-1" }).setIssuer("sras-idp").setAudience("sras-gateway").setSubject("S24000162").setJti("nomfa").setIssuedAt().setExpirationTime("10m").sign(idpSigningKeys().priv);
    expect(await checkToken(t)).toEqual({ ok: false, reason: "token_without_mfa" });
    const c = new TC();
    c.jar.set("__Host-sra_session", t);
    expect((await c.req("/api/me")).status).toBe(401);
  });
  it("TC39 the IdP address comes from configuration, never from the Host header", async () => {
    const r = await dispatch(new Request(`${BASE}/api/auth/login`, { method: "POST", headers: { host: "evil.example", "content-type": "application/json", "x-requested-with": "sras-ui", "x-forwarded-for": "192.0.2.200" }, body: JSON.stringify({ username: "isa.test", password: "wrong" }) }));
    expect(r.status).toBe(401);
  });
});

describe("Step-up throttling", () => {
  it("TC45 five wrong step-up codes lock privileged actions, even for the right code (regression for D13)", async () => {
    const r = new TC("198.51.100.60");
    await r.login("syeda.registrar");
    const [c] = await db.query<{ id: string }>("SELECT id FROM correction.requests WHERE requested_by = 'ADV202' AND status = 'pending'");
    const url = `/api/corrections/${c.id}/decision`;
    for (let i = 0; i < 5; i++) expect((await r.req(url, { body: { decision: "approve", code: String(100001 + i) } })).status).toBe(401);
    expect((await r.req(url, { body: { decision: "approve", code: codeFor("syeda.registrar") } })).status).toBe(429);
    expect((await db.query<{ status: string }>("SELECT status FROM correction.requests WHERE id = $1", [c.id]))[0].status).toBe("pending");
    expect((await db.query("SELECT 1 FROM audit.events WHERE action = 'auth.stepup_locked'")).length).toBe(1);
  });
});

describe("Demo second factor (R16)", () => {
  it("TC41 000000 works for enrollment, sign-in and step-up while the demo switch is on, and is audited", async () => {
    const c = new TC("198.51.100.50");
    expect((await c.req("/api/auth/login", { body: { username: "student.test", password: PW } })).json.next).toBe("enroll");
    await c.req("/api/auth/mfa/enroll");
    expect((await c.req("/api/auth/mfa/enroll", { body: { code: "000000" } })).status).toBe(200);
    expect(await checkToken(c.jar.get("__Host-sra_session"))).toMatchObject({ ok: true, session: { amr: ["pwd", "demo"] } });
    const r = new TC("198.51.100.51");
    await r.req("/api/auth/login", { body: { username: "registrar.test", password: PW } });
    await r.req("/api/auth/mfa/enroll");
    await r.req("/api/auth/mfa/enroll", { body: { code: "000000" } });
    const [c5] = await db.query<{ id: string }>("SELECT id FROM correction.requests WHERE requested_by = 'ADV203' AND status = 'pending'");
    expect((await r.req(`/api/corrections/${c5.id}/decision`, { body: { decision: "approve", code: "000000" } })).status).toBe(200);
    const used = await db.query<{ details: Record<string, string> }>("SELECT details FROM audit.events WHERE action IN ('auth.success','auth.stepup') AND details->>'method' = 'demo_code'");
    expect(used.length).toBeGreaterThanOrEqual(2);
  });
  it("TC42 with DEMO_MFA_BYPASS=off, 000000 is refused and demo sessions stop working", async () => {
    const c = new TC("198.51.100.52");
    await c.req("/api/auth/login", { body: { username: "auditor.test", password: PW } });
    await c.req("/api/auth/mfa/enroll");
    expect((await c.req("/api/auth/mfa/enroll", { body: { code: "000000" } })).status).toBe(200);
    process.env.DEMO_MFA_BYPASS = "off";
    try {
      expect((await c.req("/api/me")).status).toBe(401);
      const d = new TC("198.51.100.53");
      await d.req("/api/auth/login", { body: { username: "auditor.test", password: PW } });
      expect((await d.req("/api/auth/mfa", { body: { code: "000000" } })).status).toBe(401);
    } finally {
      process.env.DEMO_MFA_BYPASS = "on";
    }
  });
});

describe("Live notifications", () => {
  it("TC43 notifications reach exactly the people concerned, and each user reads only their own", async () => {
    const kinds = async (u: string) => (await db.query<{ kind: string }>("SELECT kind FROM ops.notifications WHERE user_id = $1", [u])).map((r) => r.kind);
    expect(await kinds("S24000162")).toContain("grade.changed"); // Wasan's approved correction in TC27
    expect(await kinds("ADV201")).toContain("correction.approved");
    expect(await kinds("REG301")).toContain("correction.new");
    expect(await kinds("AUD401")).toContain("alert.raised");
    expect(await kinds("S24000162")).not.toContain("correction.new");
    const mine = await student.req("/api/notifications");
    expect(mine.status).toBe(200);
    const ids = (mine.json as unknown as { id: number; kind: string }[]);
    expect(ids.every((n) => ["grade.changed", "advising.reply"].includes(n.kind))).toBe(true);
    const other = (await db.query<{ id: number }>("SELECT id FROM ops.notifications WHERE user_id = 'ADV201' LIMIT 1"))[0].id;
    await student.req("/api/notifications", { body: { ids: [Number(other)] } });
    expect((await db.query<{ read_at: string | null }>("SELECT read_at FROM ops.notifications WHERE id = $1", [other]))[0].read_at).toBeNull();
  });
});
