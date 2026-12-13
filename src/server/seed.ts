import "server-only";
import { createHash } from "node:crypto";
import { db } from "./db";
import { encrypt, hashPassword, randomId } from "./crypto";
import { demoPassword } from "./config";
import { emit } from "./audit";
import { mintServiceToken, type Ctx } from "./svc";
import { BLOCKS, COURSES, CURRENT_TERM, TERM_SEQUENCE, termOrder, fmtCode } from "@/lib/catalog";
import { notify, notifyRole } from "./notify";

/**
 * Demo data. Classmates appear by first name and last initial only (data minimisation), used with the
 * class's agreement; every grade, phone number, e-mail address and event below is synthetic.
 * Attack traffic for the threat hunt is attributed only to a clearly fictional probe account,
 * never to a real person (ethical decision E3 in the report).
 *
 * Bump SEED_VERSION whenever this data changes: the build then drops and reseeds the demo database.
 */
export const SEED_VERSION = "2026-12-14.5";

type Acct = { id: string; username: string; name: string; honorific?: string; roles: string[]; program?: string; start?: "Fall 2023" | "Spring 2024" };

const F = "Fall 2023" as const, S = "Spring 2024" as const;
export const STUDENTS: Acct[] = (
  [
    ["F23000412", "ghadah.test", "Ghadah A.", F],
    ["S24000587", "shahad.test", "Shahad A.", S],
    ["F23000633", "daniah.test", "Daniah A.", F],
    ["S24000719", "zain.test", "Zain A.", S],
    ["F23000845", "saleh.test", "Saleh A.", F],
    ["S24000162", "wasan.test", "Wasan A.", S],
    ["F23000978", "fayzah.test", "Fayzah B.", F],
    ["S24000294", "ali.test", "Ali M.", S],
    ["F23000351", "isa.test", "Isa M.", F],
    ["F23000506", "salman.test", "Salman S.", F],
    ["S24000823", "yousif.test", "Yousif S.", S],
    ["F23000267", "mohammed.test", "Mohammed Z.", F],
    ["S24009999", "probe.test", "Synthetic Probe", S],
    ["F23000100", "student.test", "Test Student", F],
  ] as const
).map(([id, username, name, start], i) => ({ id, username, name, start, roles: ["student"], program: i % 4 === 3 ? "BSc Computer Science" : "BSc Cybersecurity" }));

const PROF = "Syeda Samar Batool Shirazi";
const STAFF: Acct[] = [
  { id: "ADV201", username: "syeda.advisor", name: PROF, honorific: "Dr.", roles: ["advisor"] },
  { id: "ADV202", username: "omar.test", name: "Omar Haddad", honorific: "Dr.", roles: ["advisor", "registrar"] },
  { id: "REG301", username: "hamza.test", name: "Hamza A.", roles: ["registrar"] },
  { id: "REG302", username: "syeda.registrar", name: PROF, honorific: "Dr.", roles: ["registrar"] },
  { id: "AUD401", username: "hana.test", name: "Hana W.", roles: ["auditor"] },
  { id: "AUD402", username: "syeda.auditor", name: PROF, honorific: "Dr.", roles: ["auditor"] },
  // One test login per role, so every flow can be tried without touching anyone's real demo account.
  { id: "ADV203", username: "advisor.test", name: "Test Advisor", roles: ["advisor"] },
  { id: "REG303", username: "registrar.test", name: "Test Registrar", roles: ["registrar"] },
  { id: "AUD403", username: "auditor.test", name: "Test Auditor", roles: ["auditor"] },
];

const id = (k: string) => STUDENTS.find((s) => s.username === `${k}.test`)!.id;
export const SID = {
  ghadah: id("ghadah"), shahad: id("shahad"), daniah: id("daniah"), zain: id("zain"), saleh: id("saleh"),
  wasan: id("wasan"), fayzah: id("fayzah"), ali: id("ali"), isa: id("isa"), salman: id("salman"),
  yousif: id("yousif"), mohammed: id("mohammed"), probe: id("probe"), test: id("student"),
};

/** Grade pools per academic profile, so GPAs range from Dean's list to probation. */
const POOLS = {
  strong: ["A", "A", "A", "A-", "A-", "A-", "B+", "B+"],
  solid: ["A", "A-", "A-", "B+", "B+", "B", "B", "B-"],
  mixed: ["B+", "B", "B", "B-", "B-", "C+", "C+", "C"],
  struggling: ["B-", "C+", "C", "C", "C-", "D+", "D", "F"],
  sinking: ["C", "C-", "D+", "D", "D", "F", "F", "F"],
} as const;
type Profile = keyof typeof POOLS | "declining";
const PROFILE: Record<string, Profile> = {
  ghadah: "strong", shahad: "solid", daniah: "solid", zain: "mixed", saleh: "strong", wasan: "strong",
  fayzah: "mixed", ali: "mixed", isa: "solid", salman: "solid", yousif: "mixed", mohammed: "solid",
  // Fictional accounts carry the really low GPAs. The probe account aced year one, then discovered "hacking".
  probe: "declining", student: "struggling",
};
const profileOf = (sid: string) => {
  const key = Object.entries(SID).find(([, v]) => v === sid)![0];
  return PROFILE[key === "test" ? "student" : key];
};

const ASSIGN: Record<string, string[]> = {
  ADV201: [SID.ghadah, SID.shahad, SID.daniah, SID.zain, SID.saleh, SID.wasan, SID.salman],
  ADV202: [SID.fayzah, SID.ali, SID.isa, SID.probe],
  ADV203: [SID.test, SID.yousif, SID.mohammed],
};

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
/** Each course is taken once, so the enrollment ID is derived from student and course. */
export const enrollmentId = (sid: string, code: string) => createHash("sha256").update(`${sid}:${code}`).digest("hex").slice(0, 24);

async function ctxFor(actor: string, roles: string[], ip = "10.20.0.14"): Promise<Ctx> {
  return { svc: await mintServiceToken("ops", "audit"), requestId: randomId(8), actor: { id: actor, roles }, ip };
}

export async function seed() {
  const existing = await db.query<{ n: string }>("SELECT count(*) AS n FROM idp.accounts");
  if (Number(existing[0].n) > 0) return { seeded: false };

  const pw = await hashPassword(demoPassword());
  for (const a of [...STUDENTS, ...STAFF]) {
    const domain = a.roles.includes("student") ? "students.sras.example" : "staff.sras.example";
    await db.query(
      `INSERT INTO idp.accounts (subject, username, display_name, honorific, roles, email, password_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [a.id, a.username, a.name, a.honorific ?? null, a.roles, `${a.username}@${domain}`, pw],
    );
  }
  for (const [code, c] of Object.entries(COURSES))
    await db.query("INSERT INTO records.courses (code, title, credits) VALUES ($1,$2,$3)", [code, c.title, c.credits]);

  const rand = rng(460);
  const current = termOrder(CURRENT_TERM);
  for (const s of STUDENTS) {
    const phone = `+973 3${Math.floor(rand() * 9_000_000 + 1_000_000)}`.replace(/(\d{4})(\d{4})$/, "$1 $2");
    const startIdx = TERM_SEQUENCE.indexOf(s.start!);
    const year = s.start === F ? 4 : 3;
    await db.query(
      "INSERT INTO records.students (id, program, year_level, entry_term, phone_enc, personal_email_enc) VALUES ($1,$2,$3,$4,$5,$6)",
      [s.id, s.program, year, s.start, encrypt(phone), encrypt(`${s.username.replace(".", "_")}@mail.example`)],
    );
    // Completed terms take blocks 1, 2, 3 ... in order; the current term is always block 7.
    const terms = TERM_SEQUENCE.slice(startIdx, current - 1);
    const plan: [string, string[]][] = [...terms.map((t, i) => [t, BLOCKS[i]] as [string, string[]]), [CURRENT_TERM, BLOCKS[6]]];
    const prof = profileOf(s.id);
    for (const [ti, [term, codes]] of plan.entries())
      for (const code of codes) {
        const pool = prof === "declining" ? [POOLS.strong, POOLS.solid, POOLS.mixed, POOLS.struggling, POOLS.sinking][Math.min(ti, 4)] : POOLS[prof];
        const grade = term === CURRENT_TERM ? null : pool[Math.floor(rand() * pool.length)];
        await db.query(
          "INSERT INTO records.enrollments (id, student_id, course_code, term, term_order, grade) VALUES ($1,$2,$3,$4,$5,$6)",
          [enrollmentId(s.id, code), s.id, code, term, termOrder(term), grade],
        );
      }
  }
  for (const [adv, list] of Object.entries(ASSIGN))
    for (const st of list)
      await db.query(
        "INSERT INTO authz.assignments (advisor_id, student_id, assigned_by, assigned_at) VALUES ($1,$2,'REG301', now() - interval '90 days')",
        [adv, st],
      );

  // Fixed grades for the scripted corrections so the demo story is stable.
  const setGrade = (sid: string, code: string, g: string) => db.query("UPDATE records.enrollments SET grade = $2 WHERE id = $1", [enrollmentId(sid, code), g]);
  await setGrade(SID.salman, "CYBR330", "B+");
  await setGrade(SID.fayzah, "MATH203", "C+");
  await setGrade(SID.daniah, "CYBR320", "B");
  await setGrade(SID.isa, "COSC312", "B-");
  await setGrade(SID.test, "MATH255", "F");

  /* ---------------- Activity history (all through the real hash-chained audit emitter) ---------------- */
  const ev = async (minAgo: number, actor: string, roles: string[], action: string, outcome: "success" | "denied" | "failure", target?: string, details?: Record<string, unknown>, ip?: string) =>
    emit(await ctxFor(actor, roles, ip), { action, outcome, target, details }, { at: ago(minAgo) });
  const termOf = async (sid: string, code: string) =>
    (await db.query<{ term: string }>("SELECT term FROM records.enrollments WHERE id = $1", [enrollmentId(sid, code)]))[0].term;

  const day = 24 * 60;
  await ev(6 * day, "REG301", ["registrar"], "auth.success", "success", undefined, { username: "hamza.test", method: "totp" });
  await ev(6 * day - 4, "REG301", ["registrar"], "assignment.granted", "success", `student:${SID.probe}`, { advisor: "ADV202" });
  await ev(5 * day, "ADV201", ["advisor"], "auth.success", "success", undefined, { username: "syeda.advisor", method: "totp" });
  await ev(5 * day - 3, "ADV201", ["advisor"], "record.read", "success", `student:${SID.salman}`);

  const insertCorrection = (cid: string, sid: string, code: string, term: string, from: string, to: string, why: string, by: string, minAgo: number) =>
    db.query(
      `INSERT INTO correction.requests (id, enrollment_id, student_id, course_code, term, current_grade, proposed_grade, justification, requested_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [cid, enrollmentId(sid, code), sid, code, term, from, to, why, by, ago(minAgo).toISOString()],
    );

  // Correction 1: approved (Salman S., CYBR330, B+ -> A-), the example used in the presentation.
  const c1 = randomId(16);
  await insertCorrection(c1, SID.salman, "CYBR330", await termOf(SID.salman, "CYBR330"), "B+", "A-", "Final project rubric was mis-added: section 4 scored 18/20, not 8/20. Marking sheet re-checked with the instructor.", "ADV201", 5 * day - 6);
  await ev(5 * day - 6, "ADV201", ["advisor"], "correction.submitted", "success", `student:${SID.salman}`, { correction: c1, course: "CYBR330", from: "B+", to: "A-" });
  await ev(4 * day, "REG301", ["registrar"], "auth.stepup", "success", undefined, { purpose: "correction.decide" });
  await ev(4 * day - 1, "REG301", ["registrar"], "correction.approved", "success", `student:${SID.salman}`, { correction: c1, course: "CYBR330", from: "B+", to: "A-", requested_by: "ADV201" });
  await setGrade(SID.salman, "CYBR330", "A-");
  await db.query(
    "INSERT INTO records.grade_history (enrollment_id, correction_id, old_grade, new_grade, requested_by, approved_by, applied_at) VALUES ($1,$2,'B+','A-','ADV201','REG301',$3)",
    [enrollmentId(SID.salman, "CYBR330"), c1, ago(4 * day - 1).toISOString()],
  );
  await db.query("UPDATE correction.requests SET status = 'approved', decided_by = 'REG301', decided_at = $2 WHERE id = $1", [c1, ago(4 * day - 1).toISOString()]);

  // Correction 2: rejected.
  const c2 = randomId(16);
  await insertCorrection(c2, SID.fayzah, "MATH203", await termOf(SID.fayzah, "MATH203"), "C+", "B", "Student requested a re-mark of the final exam question 6 after the results were released.", "ADV202", 3 * day);
  await ev(3 * day, "ADV202", ["advisor", "registrar"], "correction.submitted", "success", `student:${SID.fayzah}`, { correction: c2, course: "MATH203", from: "C+", to: "B" });
  await ev(2 * day, "REG301", ["registrar"], "correction.rejected", "success", `student:${SID.fayzah}`, { correction: c2, course: "MATH203", from: "C+", to: "B", requested_by: "ADV202" });
  await db.query(
    "UPDATE correction.requests SET status = 'rejected', decided_by = 'REG301', decided_at = $2, decision_reason = $3 WHERE id = $1",
    [c2, ago(2 * day).toISOString(), "The re-mark was completed by the course coordinator and the total did not change."],
  );

  // Synthetic probing by the fictional probe account (threat-hunt data, H1). Fast sweep -> SR09 + enumeration alerts.
  await ev(2 * day - 30, SID.probe, ["student"], "auth.success", "success", undefined, { username: "probe.test", method: "totp" }, "10.20.7.66");
  const sweep = [SID.ghadah, SID.shahad, SID.daniah, SID.zain, SID.shahad, SID.saleh];
  for (const [i, t] of sweep.entries())
    await ev(2 * day - 31 - i * 0.5, SID.probe, ["student"], "authz.denied", "denied", `student:${t}`, { action: "record.read", reason: "not_owner" }, "10.20.7.66");

  // H2: repeated failures, then a success for a staff username (synthetic credential guessing).
  for (let i = 0; i < 4; i++)
    await ev(day + 20 - i, "anonymous", [], "auth.failure", "failure", undefined, { username: "omar.test", stage: "password" }, "10.20.9.201");
  await ev(day + 15, "ADV202", ["advisor", "registrar"], "auth.success", "success", undefined, { username: "omar.test", method: "totp" }, "10.20.9.201");

  // Advising activity.
  const adv = (sid: string, advisor: string, topic: string, msg: string, minAgo: number, response?: string) =>
    db.query(
      `INSERT INTO records.advising_requests (id, student_id, advisor_id, topic, message, status, response, responded_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [randomId(12), sid, advisor, topic, msg, response ? "answered" : "open", response ?? null, response ? ago(minAgo - 300).toISOString() : null, ago(minAgo).toISOString()],
    );
  await adv(SID.salman, "ADV201", "Internship and graduation timeline", "I have an internship offer for Spring 2027. Can I still graduate on time if I take the capstone alongside it?", 3 * day, "Yes. CYBR495 counts toward your degree, so take it with the capstone and you finish in Spring 2027. Book a slot so we can map the plan together.");
  await adv(SID.wasan, "ADV201", "Capstone course load", "Is it reasonable to take the capstone together with Cloud Security next term, or should I spread them out?", 20 * 60);
  await adv(SID.ghadah, "ADV201", "Elective choice", "I'm deciding between Malware Analysis and Identity and Access Management as my last elective. Which fits a SOC analyst path better?", 9 * 60);
  await adv(SID.ali, "ADV202", "Course withdrawal", "I am struggling with Cryptography. Is it too late to withdraw without a penalty?", 2 * day);

  const note = (sid: string, advisor: string, body: string, minAgo: number) =>
    db.query("INSERT INTO records.advising_notes (id, student_id, advisor_id, body, created_at) VALUES ($1,$2,$3,$4,$5)", [randomId(12), sid, advisor, body, ago(minAgo).toISOString()]);
  await note(SID.salman, "ADV201", "Discussed internship timing. On track to graduate in Spring 2027 with the capstone and internship together.", 3 * day - 200);
  await note(SID.wasan, "ADV201", "Strong semester. Recommended the security research track; follow up after Fall 2026 results.", 6 * day);
  await note(SID.daniah, "ADV201", "Lab 4 marks for Network Security appear to be missing from the final total. Raised a correction.", 50);

  // Correction 3: pending, for the registrar demo (Daniah A., CYBR320 Network Security, B -> B+).
  const c3 = randomId(16);
  await insertCorrection(c3, SID.daniah, "CYBR320", await termOf(SID.daniah, "CYBR320"), "B", "B+", "Lab 4 (firewall rules) was graded but not added to the final total. With the lab included the total is 87.5, which is a B+.", "ADV201", 45);
  await ev(45, "ADV201", ["advisor"], "correction.submitted", "success", `student:${SID.daniah}`, { correction: c3, course: "CYBR320", from: "B", to: "B+" });

  // Correction 4: pending, submitted by the dual-role advisor/registrar (separation-of-duties demo).
  const c4 = randomId(16);
  await insertCorrection(c4, SID.isa, "COSC312", await termOf(SID.isa, "COSC312"), "B-", "B", "Project 2 submission was marked late due to a portal outage confirmed by IT; the late penalty should not apply.", "ADV202", 25);
  await ev(25, "ADV202", ["advisor", "registrar"], "correction.submitted", "success", `student:${SID.isa}`, { correction: c4, course: "COSC312", from: "B-", to: "B" });

  // Test accounts: a pending correction for registrar.test and an open question for advisor.test.
  await setGrade(SID.test, "CYBR310", "B");
  const c5 = randomId(16);
  await insertCorrection(c5, SID.test, "CYBR310", await termOf(SID.test, "CYBR310"), "B", "A-", "Test request: the lab report was graded against last year's rubric.", "ADV203", 15);
  await ev(15, "ADV203", ["advisor"], "correction.submitted", "success", `student:${SID.test}`, { correction: c5, course: "CYBR310", from: "B", to: "A-" });
  await adv(SID.test, "ADV203", "About that F in Linear Algebra", "I got an F in MATH 255. Do I have to retake it before I can graduate, and can I take it in Spring 2027?", 30);
  await adv(SID.probe, "ADV202", "Viewing other students' grades", "Why can't I open other students' records? Asking for a friend.", 2 * day - 40);

  // Unread notifications waiting for people's next sign-in.
  await notify([SID.salman], "grade.changed", "Your grade has been updated", `${COURSES.CYBR330.title} (${fmtCode("CYBR330")}), Spring 2026`, { course: "CYBR330", title: COURSES.CYBR330.title, term: "Spring 2026", from: "B+", to: "A-" });
  await notify(["ADV201"], "correction.approved", "Correction approved", `Salman S.'s ${fmtCode("CYBR330")} grade is now A- (was B+). Approved by Hamza A.`, { correction: c1 });
  await notifyRole("registrar", "correction.new", "New grade correction to review", `Dr. Syeda Samar Batool Shirazi asks to change Daniah A.'s ${fmtCode("CYBR320")} grade from B to B+.`, { correction: c3 });
  await notifyRole("registrar", "correction.new", "New grade correction to review", `Test Advisor asks to change Test Student's ${fmtCode("CYBR310")} grade from B to A-.`, { correction: c5 });

  await db.query(
    "INSERT INTO ops.meta (key, value) VALUES ('seed_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [SEED_VERSION],
  );
  return { seeded: true, version: SEED_VERSION, accounts: STUDENTS.length + STAFF.length };
}
