import "server-only";
import { createHash } from "node:crypto";
import { db } from "./db";
import { encrypt, hashPassword, randomId } from "./crypto";
import { demoPassword } from "./config";
import { emit } from "./audit";
import { mintServiceToken, type Ctx } from "./svc";
import { GRADES } from "./validation";

/**
 * Demo data. Student names are the CYBR460 class roster (first and last name only), used with the
 * class's agreement; every grade, phone number, e-mail address and event below is synthetic.
 * Attack traffic for the threat hunt is attributed only to a clearly fictional probe account,
 * never to a real person (ethical decision E3 in the report).
 */
type Acct = { id: string; username: string; name: string; honorific?: string; roles: string[]; program?: string };

const STUDENTS: Acct[] = [
  ["STU1001", "ghadah.alelaiw", "Ghadah Alelaiw"],
  ["STU1002", "shahad.alkawari", "Shahad Alkawari"],
  ["STU1003", "daniah.almarkhi", "Daniah Almarkhi"],
  ["STU1004", "zain.alqutami", "Zain Alqutami"],
  ["STU1005", "saleh.alturki", "Saleh Alturki"],
  ["STU1006", "wasan.alzayani", "Wasan Alzayani"],
  ["STU1007", "fayzah.bindaineh", "Fayzah Bindaineh"],
  ["STU1008", "ali.mohamed", "Ali Mohamed"],
  ["STU1009", "isa.mohamed", "Isa Mohamed"],
  ["STU1010", "salman.salem", "Salman Salem"],
  ["STU1011", "yousif.shakeeb", "Yousif Shakeeb"],
  ["STU1012", "mohammed.zare", "Mohammed Zare"],
  ["STU1099", "probe.student", "Synthetic Probe"],
].map(([id, username, name], i) => ({ id, username, name, roles: ["student"], program: i % 4 === 3 ? "BSc Computer Science" : "BSc Cybersecurity" }));

const STAFF: Acct[] = [
  { id: "ADV201", username: "s.shirazi", name: "Syeda Samar Batool Shirazi", honorific: "Dr.", roles: ["advisor"] },
  { id: "ADV202", username: "o.haddad", name: "Omar Haddad", honorific: "Dr.", roles: ["advisor", "registrar"] },
  { id: "REG301", username: "hamza.alkhaldi", name: "Hamza Alkhaldi", roles: ["registrar"] },
  { id: "REG302", username: "s.shirazi.registrar", name: "Syeda Shirazi", honorific: "Dr.", roles: ["registrar"] },
  { id: "AUD401", username: "hana.wahban", name: "Hana Wahban", roles: ["auditor"] },
  { id: "AUD402", username: "s.shirazi.auditor", name: "Syeda Shirazi", honorific: "Dr.", roles: ["auditor"] },
];

const COURSES: [string, string, number][] = [
  ["CYBR460", "Secure Software Design and Engineering", 3],
  ["CYBR420", "Cloud Security", 3],
  ["CYBR410", "Digital Forensics", 3],
  ["CYBR350", "Applied Cryptography", 3],
  ["CYBR330", "Network Security", 3],
  ["CYBR301", "Ethical Hacking", 3],
  ["CSCI310", "Operating Systems", 3],
  ["CSCI250", "Database Systems", 3],
  ["CSCI210", "Data Structures", 4],
  ["MATH201", "Discrete Mathematics", 3],
  ["STAT210", "Probability and Statistics", 3],
  ["ENGL200", "Technical Writing", 2],
];

const PLAN: { term: string; order: number; courses: string[] }[] = [
  { term: "Fall 2025", order: 1, courses: ["CSCI210", "MATH201", "CYBR301", "ENGL200"] },
  { term: "Spring 2026", order: 2, courses: ["CYBR330", "CYBR350", "CSCI250", "STAT210"] },
  { term: "Fall 2026", order: 3, courses: ["CYBR460", "CYBR420", "CYBR410", "CSCI310"] },
];

const ASSIGN: Record<string, string[]> = {
  ADV201: ["STU1001", "STU1002", "STU1003", "STU1004", "STU1005", "STU1006", "STU1010"],
  ADV202: ["STU1007", "STU1008", "STU1009", "STU1011", "STU1012", "STU1099"],
};

// Deterministic PRNG so every reset produces the same synthetic transcript.
function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const WEIGHTED = ["A", "A", "A-", "A-", "A-", "B+", "B+", "B+", "B", "B", "B-", "C+"];

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const hex24 = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);

async function ctxFor(actor: string, roles: string[], ip = "10.20.0.14"): Promise<Ctx> {
  return { svc: await mintServiceToken("ops", "audit"), requestId: randomId(8), actor: { id: actor, roles }, ip };
}

export async function seed() {
  const existing = await db.query<{ n: string }>("SELECT count(*) AS n FROM idp.accounts");
  if (Number(existing[0].n) > 0) return { seeded: false };

  const pw = await hashPassword(demoPassword());
  for (const a of [...STUDENTS, ...STAFF]) {
    const domain = a.roles.includes("student") ? "students.atrium.example" : "staff.atrium.example";
    await db.query(
      `INSERT INTO idp.accounts (subject, username, display_name, honorific, roles, email, password_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [a.id, a.username, a.name, a.honorific ?? null, a.roles, `${a.username}@${domain}`, pw],
    );
  }
  for (const [code, title, credits] of COURSES)
    await db.query("INSERT INTO records.courses (code, title, credits) VALUES ($1,$2,$3)", [code, title, credits]);

  const rand = rng(460);
  for (const s of STUDENTS) {
    const phone = `+973 3${Math.floor(rand() * 9_000_000 + 1_000_000)}`.replace(/(\d{4})(\d{4})$/, "$1 $2");
    await db.query(
      "INSERT INTO records.students (id, program, year_level, entry_term, phone_enc, personal_email_enc) VALUES ($1,$2,4,'Fall 2023',$3,$4)",
      [s.id, s.program, encrypt(phone), encrypt(`${s.username.replace(".", "_")}@mail.example`)],
    );
    for (const t of PLAN)
      for (const c of t.courses) {
        const grade = t.order === 3 ? null : WEIGHTED[Math.floor(rand() * WEIGHTED.length)];
        await db.query(
          "INSERT INTO records.enrollments (id, student_id, course_code, term, term_order, grade) VALUES ($1,$2,$3,$4,$5,$6)",
          [hex24(`${s.id}${c}${t.order}`), s.id, c, t.term, t.order, grade],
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
  const setGrade = (sid: string, code: string, order: number, g: string) =>
    db.query("UPDATE records.enrollments SET grade = $2 WHERE id = $1", [hex24(`${sid}${code}${order}`), g]);
  await setGrade("STU1010", "CYBR350", 2, "B+");
  await setGrade("STU1007", "MATH201", 1, "C+");
  await setGrade("STU1003", "CYBR330", 2, "B");
  await setGrade("STU1009", "CSCI250", 2, "B-");
  await setGrade("STU1006", "CYBR350", 2, "A-");

  /* ---------------- Activity history (all through the real hash-chained audit emitter) ---------------- */
  const ev = async (minAgo: number, actor: string, roles: string[], action: string, outcome: "success" | "denied" | "failure", target?: string, details?: Record<string, unknown>, ip?: string) =>
    emit(await ctxFor(actor, roles, ip), { action, outcome, target, details }, { at: ago(minAgo) });

  const day = 24 * 60;
  await ev(6 * day, "REG301", ["registrar"], "auth.success", "success", undefined, { username: "hamza.alkhaldi", method: "totp" });
  await ev(6 * day - 4, "REG301", ["registrar"], "assignment.granted", "success", "student:STU1099", { advisor: "ADV202" });
  await ev(5 * day, "ADV201", ["advisor"], "auth.success", "success", undefined, { username: "s.shirazi", method: "totp" });
  await ev(5 * day - 3, "ADV201", ["advisor"], "record.read", "success", "student:STU1010");

  // Correction 1 — approved (Salman, CYBR350, B+ -> A-), the example used in the presentation.
  const c1 = randomId(16);
  const enr1 = hex24("STU1010CYBR3502");
  await db.query(
    `INSERT INTO correction.requests (id, enrollment_id, student_id, course_code, term, current_grade, proposed_grade, justification, requested_by, created_at)
     VALUES ($1,$2,'STU1010','CYBR350','Spring 2026','B+','A-',$3,'ADV201', $4)`,
    [c1, enr1, "Final project rubric was mis-added: section 4 scored 18/20, not 8/20. Marking sheet re-checked with the instructor.", ago(5 * day - 6).toISOString()],
  );
  await ev(5 * day - 6, "ADV201", ["advisor"], "correction.submitted", "success", "student:STU1010", { correction: c1, course: "CYBR350", from: "B+", to: "A-" });
  await ev(4 * day, "REG301", ["registrar"], "auth.stepup", "success", undefined, { purpose: "correction.decide" });
  await ev(4 * day - 1, "REG301", ["registrar"], "correction.approved", "success", "student:STU1010", { correction: c1, course: "CYBR350", from: "B+", to: "A-", requested_by: "ADV201" });
  await db.query("UPDATE records.enrollments SET grade = 'A-' WHERE id = $1", [enr1]);
  await db.query(
    "INSERT INTO records.grade_history (enrollment_id, correction_id, old_grade, new_grade, requested_by, approved_by, applied_at) VALUES ($1,$2,'B+','A-','ADV201','REG301',$3)",
    [enr1, c1, ago(4 * day - 1).toISOString()],
  );
  await db.query("UPDATE correction.requests SET status = 'approved', decided_by = 'REG301', decided_at = $2 WHERE id = $1", [c1, ago(4 * day - 1).toISOString()]);

  // Correction 2 — rejected.
  const c2 = randomId(16);
  await db.query(
    `INSERT INTO correction.requests (id, enrollment_id, student_id, course_code, term, current_grade, proposed_grade, justification, requested_by, created_at)
     VALUES ($1,$2,'STU1007','MATH201','Fall 2025','C+','B',$3,'ADV202',$4)`,
    [c2, hex24("STU1007MATH2011"), "Student requested a re-mark of the final exam question 6 after the results were released.", ago(3 * day).toISOString()],
  );
  await ev(3 * day, "ADV202", ["advisor", "registrar"], "correction.submitted", "success", "student:STU1007", { correction: c2, course: "MATH201", from: "C+", to: "B" });
  await ev(2 * day, "REG301", ["registrar"], "correction.rejected", "success", "student:STU1007", { correction: c2, course: "MATH201", from: "C+", to: "B", requested_by: "ADV202" });
  await db.query(
    "UPDATE correction.requests SET status = 'rejected', decided_by = 'REG301', decided_at = $2, decision_reason = $3 WHERE id = $1",
    [c2, ago(2 * day).toISOString(), "The re-mark was completed by the course coordinator and the total did not change."],
  );

  // Synthetic probing by the fictional probe account (threat-hunt data, H1). Fast sweep -> SR09 + enumeration alerts.
  await ev(2 * day - 30, "STU1099", ["student"], "auth.success", "success", undefined, { username: "probe.student", method: "totp" }, "10.20.7.66");
  const sweep = ["STU1001", "STU1002", "STU1003", "STU1004", "STU1002", "STU1005"];
  for (const [i, t] of sweep.entries())
    await ev(2 * day - 31 - i * 0.5, "STU1099", ["student"], "authz.denied", "denied", `student:${t}`, { action: "record.read", reason: "not_owner" }, "10.20.7.66");

  // H2: repeated failures, then a success for a staff username (synthetic credential guessing).
  for (let i = 0; i < 4; i++)
    await ev(day + 20 - i, "anonymous", [], "auth.failure", "failure", undefined, { username: "o.haddad", stage: "password" }, "10.20.9.201");
  await ev(day + 15, "ADV202", ["advisor", "registrar"], "auth.success", "success", undefined, { username: "o.haddad", method: "totp" }, "10.20.9.201");

  // Advising activity.
  const adv = (id: string, sid: string, advisor: string, topic: string, msg: string, minAgo: number, response?: string) =>
    db.query(
      `INSERT INTO records.advising_requests (id, student_id, advisor_id, topic, message, status, response, responded_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, sid, advisor, topic, msg, response ? "answered" : "open", response ?? null, response ? ago(minAgo - 300).toISOString() : null, ago(minAgo).toISOString()],
    );
  await adv(randomId(12), "STU1010", "ADV201", "Internship and graduation timeline", "I have an internship offer for Spring 2027. Can I still graduate on time if I take two courses online?", 3 * day, "Yes, if you take CYBR499 and one elective. Book a slot so we can map the plan together.");
  await adv(randomId(12), "STU1006", "ADV201", "Capstone course load", "Is it reasonable to take the capstone together with Cloud Security next term, or should I spread them out?", 20 * 60);
  await adv(randomId(12), "STU1001", "ADV201", "Elective choice", "I'm deciding between Digital Forensics and Cloud Security as my last elective. Which fits a SOC analyst path better?", 9 * 60);
  await adv(randomId(12), "STU1008", "ADV202", "Course withdrawal", "I am struggling with Operating Systems. What is the last date to withdraw without a penalty?", 2 * day);

  const note = (sid: string, advisor: string, body: string, minAgo: number) =>
    db.query("INSERT INTO records.advising_notes (id, student_id, advisor_id, body, created_at) VALUES ($1,$2,$3,$4,$5)", [randomId(12), sid, advisor, body, ago(minAgo).toISOString()]);
  await note("STU1010", "ADV201", "Discussed internship timing. On track for graduation if the remaining elective is taken in Summer 2027.", 3 * day - 200);
  await note("STU1006", "ADV201", "Strong semester. Recommended the security research track; follow up after Fall 2026 results.", 6 * day);
  await note("STU1003", "ADV201", "Lab 4 marks for Network Security appear to be missing from the final total. Raised a correction.", 50);

  // Correction 3 — pending, for the registrar demo (Daniah, CYBR330, B -> B+).
  const c3 = randomId(16);
  await db.query(
    `INSERT INTO correction.requests (id, enrollment_id, student_id, course_code, term, current_grade, proposed_grade, justification, requested_by, created_at)
     VALUES ($1,$2,'STU1003','CYBR330','Spring 2026','B','B+',$3,'ADV201',$4)`,
    [c3, hex24("STU1003CYBR3302"), "Lab 4 (firewall rules) was graded but not added to the final total. With the lab included the total is 87.5, which is a B+.", ago(45).toISOString()],
  );
  await ev(45, "ADV201", ["advisor"], "correction.submitted", "success", "student:STU1003", { correction: c3, course: "CYBR330", from: "B", to: "B+" });

  // Correction 4 — pending, submitted by the dual-role advisor/registrar (separation-of-duties demo).
  const c4 = randomId(16);
  await db.query(
    `INSERT INTO correction.requests (id, enrollment_id, student_id, course_code, term, current_grade, proposed_grade, justification, requested_by, created_at)
     VALUES ($1,$2,'STU1009','CSCI250','Spring 2026','B-','B',$3,'ADV202',$4)`,
    [c4, hex24("STU1009CSCI2502"), "Project 2 submission was marked late due to a portal outage confirmed by IT; the late penalty should not apply.", ago(25).toISOString()],
  );
  await ev(25, "ADV202", ["advisor", "registrar"], "correction.submitted", "success", "student:STU1009", { correction: c4, course: "CSCI250", from: "B-", to: "B" });

  return { seeded: true, accounts: STUDENTS.length + STAFF.length, grades: GRADES.length };
}
