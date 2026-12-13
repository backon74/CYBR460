import "server-only";
import { db } from "./db";
import { decrypt, randomId } from "./crypto";
import { acceptServiceToken, forward, ServiceAuthError, type Ctx } from "./svc";
import { decide } from "./authz";
import { emitSoft } from "./audit";
import { forbidden, notFound } from "./errors";
import { GRADE_POINTS } from "./validation";
import { notify, nameOf } from "./notify";

/**
 * Records service (SR01, SR02, SR08). It enforces (PEP) — every read or write first asks the PDP.
 * Advisors have no operation here that writes a grade; only applyCorrection does, and it accepts
 * calls from the correction service alone.
 */
const toAuthz = (ctx: Ctx) => forward(ctx, "records", "authz");
const toAudit = (ctx: Ctx) => forward(ctx, "records", "audit");

async function guard(ctx: Ctx, action: Parameters<typeof decide>[1], studentId: string) {
  const d = await decide(await toAuthz(ctx), action, { studentId });
  // Same 403 whether the student exists or not, so the response leaks nothing (T01).
  if (!d.allow) throw forbidden();
}

export interface EnrollmentRow {
  id: string;
  student_id: string;
  course_code: string;
  title: string;
  credits: number;
  term: string;
  term_order: number;
  grade: string | null;
}

export function gpaOf(rows: { grade: string | null; credits: number }[]) {
  const graded = rows.filter((r) => r.grade && r.grade in GRADE_POINTS);
  const credits = graded.reduce((s, r) => s + r.credits, 0);
  const points = graded.reduce((s, r) => s + GRADE_POINTS[r.grade!] * r.credits, 0);
  return { gpa: credits ? Math.round((points / credits) * 100) / 100 : null, credits };
}

export async function getRecord(ctx: Ctx, studentId: string) {
  await acceptServiceToken(ctx.svc, "records");
  await guard(ctx, "record.read", studentId);
  const [profile] = await db.query<Record<string, unknown>>(
    `SELECT s.id, a.display_name AS name, a.email, s.program, s.year_level, s.entry_term, s.phone_enc, s.personal_email_enc
       FROM records.students s JOIN idp.accounts a ON a.subject = s.id WHERE s.id = $1`,
    [studentId],
  );
  if (!profile) throw forbidden();
  const enrollments = await db.query<EnrollmentRow>(
    `SELECT e.id, e.student_id, e.course_code, c.title, c.credits, e.term, e.term_order, e.grade
       FROM records.enrollments e JOIN records.courses c ON c.code = e.course_code
      WHERE e.student_id = $1 ORDER BY e.term_order DESC, e.course_code`,
    [studentId],
  );
  const history = await db.query(
    `SELECT h.correction_id, h.old_grade, h.new_grade, h.applied_at, e.course_code, e.term,
            rq.display_name AS requested_by_name, ap.display_name AS approved_by_name
       FROM records.grade_history h JOIN records.enrollments e ON e.id = h.enrollment_id
       LEFT JOIN idp.accounts rq ON rq.subject = h.requested_by
       LEFT JOIN idp.accounts ap ON ap.subject = h.approved_by
      WHERE e.student_id = $1 ORDER BY h.applied_at DESC`,
    [studentId],
  );
  const advisor = await db.query(
    `SELECT a.subject AS id, a.display_name AS name, a.honorific, a.email FROM authz.assignments x
       JOIN idp.accounts a ON a.subject = x.advisor_id WHERE x.student_id = $1 AND x.active LIMIT 1`,
    [studentId],
  );
  // Least privilege: contact details only for the student and their current advisor, never the registrar.
  const seesContact = ctx.actor.id === studentId || ctx.actor.roles.includes("advisor");
  const contact = seesContact
    ? {
        phone: profile.phone_enc ? decrypt(String(profile.phone_enc)) : null,
        personalEmail: profile.personal_email_enc ? decrypt(String(profile.personal_email_enc)) : null,
      }
    : null;
  await emitSoft(await toAudit(ctx), { action: "record.read", outcome: "success", target: `student:${studentId}` });
  // Corrections still waiting for a registrar, so the transcript can show them in place.
  const pending = await db.query(
    `SELECT enrollment_id, current_grade, proposed_grade, status, created_at FROM correction.requests
      WHERE student_id = $1 AND status IN ('pending','approving')`,
    [studentId],
  );
  const { phone_enc: _p, personal_email_enc: _e, ...safe } = profile;
  void _p; void _e;
  const graded = enrollments.filter((e) => e.grade);
  return {
    profile: safe,
    contact,
    advisor: advisor[0] ?? null,
    enrollments,
    history,
    pending,
    summary: { ...gpaOf(graded), inProgress: enrollments.filter((e) => !e.grade).length },
  };
}

export async function listAdvisees(ctx: Ctx) {
  await acceptServiceToken(ctx.svc, "records");
  const d = await decide(await toAuthz(ctx), "advisees.list");
  if (!d.allow) throw forbidden();
  const rows = await db.query<{ id: string; name: string; program: string; year_level: number; open_requests: string }>(
    `SELECT s.id, a.display_name AS name, s.program, s.year_level,
            (SELECT count(*) FROM records.advising_requests r WHERE r.student_id = s.id AND r.status = 'open') AS open_requests
       FROM authz.assignments x JOIN records.students s ON s.id = x.student_id JOIN idp.accounts a ON a.subject = s.id
      WHERE x.advisor_id = $1 AND x.active ORDER BY a.display_name`,
    [ctx.actor.id],
  );
  const grades = await db.query<{ student_id: string; grade: string | null; credits: number }>(
    `SELECT e.student_id, e.grade, c.credits FROM records.enrollments e JOIN records.courses c ON c.code = e.course_code
      WHERE e.student_id IN (SELECT student_id FROM authz.assignments WHERE advisor_id = $1 AND active)`,
    [ctx.actor.id],
  );
  return rows.map((r) => ({ ...r, ...gpaOf(grades.filter((g) => g.student_id === r.id)), open_requests: Number(r.open_requests) }));
}

/* ------------------------------ Advising (workflow 1) ------------------------------ */
export async function listAdvising(ctx: Ctx) {
  await acceptServiceToken(ctx.svc, "records");
  if (ctx.actor.roles.includes("student"))
    return db.query(
      `SELECT r.*, a.display_name AS advisor_name FROM records.advising_requests r JOIN idp.accounts a ON a.subject = r.advisor_id
        WHERE r.student_id = $1 ORDER BY r.created_at DESC`,
      [ctx.actor.id],
    );
  if (ctx.actor.roles.includes("advisor"))
    return db.query(
      `SELECT r.*, s.display_name AS student_name FROM records.advising_requests r JOIN idp.accounts s ON s.subject = r.student_id
        WHERE r.student_id IN (SELECT student_id FROM authz.assignments WHERE advisor_id = $1 AND active)
        ORDER BY (r.status = 'open') DESC, r.created_at DESC`,
      [ctx.actor.id],
    );
  throw forbidden();
}

export async function createAdvising(ctx: Ctx, topic: string, message: string) {
  await acceptServiceToken(ctx.svc, "records");
  await guard(ctx, "advising.create", ctx.actor.id);
  const adv = await db.query<{ advisor_id: string }>(
    "SELECT advisor_id FROM authz.assignments WHERE student_id = $1 AND active LIMIT 1",
    [ctx.actor.id],
  );
  if (!adv[0]) throw notFound();
  const id = randomId(12);
  await db.query(
    "INSERT INTO records.advising_requests (id, student_id, advisor_id, topic, message) VALUES ($1,$2,$3,$4,$5)",
    [id, ctx.actor.id, adv[0].advisor_id, topic, message],
  );
  await emitSoft(await toAudit(ctx), { action: "advising.request_created", outcome: "success", target: `student:${ctx.actor.id}`, details: { request: id } });
  await notify([adv[0].advisor_id], "advising.new", "New question from a student", `${await nameOf(ctx.actor.id)}: ${topic}`, { request: id });
  return { id };
}

export async function respondAdvising(ctx: Ctx, requestId: string, response: string) {
  await acceptServiceToken(ctx.svc, "records");
  const [r] = await db.query<{ student_id: string }>("SELECT student_id FROM records.advising_requests WHERE id = $1", [requestId]);
  if (!r) throw notFound();
  await guard(ctx, "advising.respond", r.student_id);
  await db.query(
    "UPDATE records.advising_requests SET response = $2, status = 'answered', responded_at = now() WHERE id = $1",
    [requestId, response],
  );
  await emitSoft(await toAudit(ctx), { action: "advising.responded", outcome: "success", target: `student:${r.student_id}`, details: { request: requestId } });
  await notify([r.student_id], "advising.reply", "Your advisor replied", `${await nameOf(ctx.actor.id)} answered your question.`, { request: requestId });
}

export async function listNotes(ctx: Ctx, studentId: string) {
  await acceptServiceToken(ctx.svc, "records");
  await guard(ctx, "note.read", studentId);
  return db.query(
    `SELECT n.id, n.body, n.created_at, a.display_name AS author FROM records.advising_notes n
       JOIN idp.accounts a ON a.subject = n.advisor_id WHERE n.student_id = $1 ORDER BY n.created_at DESC`,
    [studentId],
  );
}

export async function addNote(ctx: Ctx, studentId: string, body: string) {
  await acceptServiceToken(ctx.svc, "records");
  await guard(ctx, "note.create", studentId);
  const id = randomId(12);
  await db.query("INSERT INTO records.advising_notes (id, student_id, advisor_id, body) VALUES ($1,$2,$3,$4)", [id, studentId, ctx.actor.id, body]);
  await emitSoft(await toAudit(ctx), { action: "note.created", outcome: "success", target: `student:${studentId}` });
  return { id };
}

/* -------------------- Internal operations for the correction service only -------------------- */
async function onlyCorrection(ctx: Ctx) {
  const caller = await acceptServiceToken(ctx.svc, "records");
  if (caller !== "correction") throw new ServiceAuthError("operation_restricted_to_correction_service");
}

export async function getEnrollment(ctx: Ctx, enrollmentId: string) {
  await onlyCorrection(ctx);
  const [e] = await db.query<EnrollmentRow>(
    `SELECT e.id, e.student_id, e.course_code, c.title, c.credits, e.term, e.term_order, e.grade
       FROM records.enrollments e JOIN records.courses c ON c.code = e.course_code WHERE e.id = $1`,
    [enrollmentId],
  );
  return e ?? null;
}

/** Applies an approved change exactly once: the grade only moves if it still equals old_grade, and the
 *  UNIQUE(correction_id) in grade_history makes a replay impossible (SR08, TC28/TC29). */
export async function applyCorrection(
  ctx: Ctx,
  c: { correctionId: string; enrollmentId: string; oldGrade: string; newGrade: string; requestedBy: string },
) {
  await onlyCorrection(ctx);
  return db.tx(async (q) => {
    const upd = await q.query(
      "UPDATE records.enrollments SET grade = $3, updated_at = now() WHERE id = $1 AND grade = $2 RETURNING id",
      [c.enrollmentId, c.oldGrade, c.newGrade],
    );
    if (upd.length !== 1) throw new Error("grade changed since the request was made");
    await q.query(
      `INSERT INTO records.grade_history (enrollment_id, correction_id, old_grade, new_grade, requested_by, approved_by)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [c.enrollmentId, c.correctionId, c.oldGrade, c.newGrade, c.requestedBy, ctx.actor.id],
    );
    return true;
  });
}

