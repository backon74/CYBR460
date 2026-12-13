import "server-only";
import { db } from "./db";
import { randomId } from "./crypto";
import { acceptServiceToken, forward, type Ctx } from "./svc";
import { decide } from "./authz";
import { emit, emitSoft, AuditUnavailableError } from "./audit";
import { applyCorrection, getEnrollment } from "./records";
import { AppError, conflict, forbidden, notFound, unavailable } from "./errors";
import { notify, notifyRole, nameOf } from "./notify";
import { fmtCode } from "@/lib/catalog";

/**
 * Correction service — workflow 2 (SR02, SR03, SR08).
 * State machine: pending -> approving -> approved | rejected | failed. The move out of pending
 * is a single conditional UPDATE (atomic claim), so concurrent decisions cannot both win.
 * Terminal states are locked by a database trigger.
 */
const toAuthz = (ctx: Ctx) => forward(ctx, "correction", "authz");
const toAudit = (ctx: Ctx) => forward(ctx, "correction", "audit");
const toRecords = (ctx: Ctx) => forward(ctx, "correction", "records");

export interface CorrectionRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  course_code: string;
  term: string;
  current_grade: string;
  proposed_grade: string;
  justification: string;
  requested_by: string;
  status: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  created_at: string;
}

export async function submit(
  ctx: Ctx,
  input: { enrollmentId: string; expectedCurrentGrade: string; proposedGrade: string; justification: string },
) {
  await acceptServiceToken(ctx.svc, "correction");
  // The student is derived from the enrollment record, never taken from the client (TC08).
  const enr = await getEnrollment(await toRecords(ctx), input.enrollmentId);
  if (!enr) throw notFound();
  const d = await decide(await toAuthz(ctx), "correction.submit", { studentId: enr.student_id });
  if (!d.allow) throw forbidden();
  if (!enr.grade) throw new AppError(422, "not_graded", "This course has no final grade yet, so there is nothing to correct.");
  if (enr.grade !== input.expectedCurrentGrade)
    throw conflict("The grade changed after you opened this form. Reload the record and try again.");
  if (enr.grade === input.proposedGrade) throw new AppError(422, "no_change", "The proposed grade is the same as the current grade.");

  const id = randomId(16);
  try {
    await db.query(
      `INSERT INTO correction.requests (id, enrollment_id, student_id, course_code, term, current_grade, proposed_grade, justification, requested_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, enr.id, enr.student_id, enr.course_code, enr.term, enr.grade, input.proposedGrade, input.justification, ctx.actor.id],
    );
  } catch (e) {
    if (/one_open_correction_per_enrollment|duplicate key/i.test((e as Error).message))
      throw conflict("There is already an open correction for this course. Wait for the registrar's decision.");
    throw e;
  }
  try {
    // Critical event: a correction that cannot be audited is voided (fail closed, DD04, TC22).
    await emit(await toAudit(ctx), {
      action: "correction.submitted",
      outcome: "success",
      target: `student:${enr.student_id}`,
      details: { correction: id, course: enr.course_code, from: enr.grade, to: input.proposedGrade },
    });
  } catch (e) {
    await db.query("UPDATE correction.requests SET status = 'failed', decision_reason = 'audit unavailable' WHERE id = $1", [id]);
    if (e instanceof AuditUnavailableError) throw unavailable("The audit service is unavailable, so the correction was not submitted. Nothing was changed.");
    throw e;
  }
  const student = await nameOf(enr.student_id);
  await notifyRole("registrar", "correction.new", "New grade correction to review",
    `${await nameOf(ctx.actor.id)} asks to change ${student}'s ${fmtCode(enr.course_code)} grade from ${enr.grade} to ${input.proposedGrade}.`,
    { correction: id, from: enr.grade, to: input.proposedGrade, course: enr.course_code, student }, { except: ctx.actor.id });
  return { id, status: "pending" };
}

export async function list(ctx: Ctx, scope: "mine" | "queue" | "decided") {
  await acceptServiceToken(ctx.svc, "correction");
  const base = `SELECT r.*, s.display_name AS student_name, rq.display_name AS requested_by_name, dc.display_name AS decided_by_name, c.title AS course_title
                  FROM correction.requests r JOIN idp.accounts s ON s.subject = r.student_id
                  JOIN idp.accounts rq ON rq.subject = r.requested_by LEFT JOIN idp.accounts dc ON dc.subject = r.decided_by
                  JOIN records.courses c ON c.code = r.course_code`;
  if (scope === "mine") {
    if (!ctx.actor.roles.includes("advisor")) throw forbidden();
    return db.query(`${base} WHERE r.requested_by = $1 ORDER BY r.created_at DESC LIMIT 100`, [ctx.actor.id]);
  }
  const d = await decide(await toAuthz(ctx), "correction.read", {});
  if (!d.allow) throw forbidden();
  return scope === "queue"
    ? db.query(`${base} WHERE r.status IN ('pending','approving') ORDER BY r.created_at ASC LIMIT 100`)
    : db.query(`${base} WHERE r.status IN ('approved','rejected','failed') ORDER BY r.decided_at DESC NULLS LAST LIMIT 100`);
}

export async function decideCorrection(ctx: Ctx, id: string, decision: "approve" | "reject", reason?: string) {
  await acceptServiceToken(ctx.svc, "correction");
  const [req] = await db.query<CorrectionRow>("SELECT * FROM correction.requests WHERE id = $1", [id]);
  if (!req) throw notFound();
  const d = await decide(await toAuthz(ctx), "correction.decide", { correctionRequestedBy: req.requested_by, studentId: req.student_id });
  if (!d.allow) {
    if (d.reason === "separation_of_duties")
      throw new AppError(403, "separation_of_duties", "You submitted this correction, so you can't decide it. Another registrar must review it.");
    throw forbidden();
  }
  if (decision === "reject" && (!reason || reason.length < 5))
    throw new AppError(422, "reason_required", "Give the advisor a short reason for the rejection.");

  // Atomic claim: only one caller can move the request out of 'pending'.
  const claimed = await db.query<CorrectionRow>(
    "UPDATE correction.requests SET status = 'approving' WHERE id = $1 AND status = 'pending' RETURNING *",
    [id],
  );
  if (claimed.length !== 1) throw conflict("This correction has already been decided.");
  const release = () => db.query("UPDATE correction.requests SET status = 'pending' WHERE id = $1 AND status = 'approving'", [id]);

  if (decision === "approve") {
    // Re-validate at decision time (Time-and-State kingdom): the request may be stale.
    const assigned = await db.query(
      "SELECT 1 FROM authz.assignments WHERE advisor_id = $1 AND student_id = $2 AND active",
      [req.requested_by, req.student_id],
    );
    const enr = await getEnrollment(await toRecords(ctx), req.enrollment_id);
    const staleReason = !assigned.length
      ? "the requesting advisor is no longer assigned to this student"
      : enr?.grade !== req.current_grade
        ? "the grade changed after the request was submitted"
        : null;
    if (staleReason) {
      await db.query(
        "UPDATE correction.requests SET status = 'failed', decided_by = $2, decided_at = now(), decision_reason = $3 WHERE id = $1",
        [id, ctx.actor.id, `stale: ${staleReason}`],
      );
      await emitSoft(await toAudit(ctx), { action: "correction.stale_refused", outcome: "denied", target: `student:${req.student_id}`, details: { correction: id, reason: staleReason } });
      await notify([req.requested_by], "correction.closed", "Your correction was closed",
        `${fmtCode(req.course_code)} for ${await nameOf(req.student_id)} could not be approved: ${staleReason}.`, { correction: id });
      throw conflict(`This request can't be approved: ${staleReason}. It has been closed.`);
    }
  }

  try {
    await emit(await toAudit(ctx), {
      action: decision === "approve" ? "correction.approved" : "correction.rejected",
      outcome: "success",
      target: `student:${req.student_id}`,
      details: { correction: id, course: req.course_code, from: req.current_grade, to: req.proposed_grade, requested_by: req.requested_by },
    });
  } catch (e) {
    await release();
    if (e instanceof AuditUnavailableError) throw unavailable("The audit service is unavailable, so the decision was not recorded and nothing changed.");
    throw e;
  }

  if (decision === "reject") {
    await db.query(
      "UPDATE correction.requests SET status = 'rejected', decided_by = $2, decided_at = now(), decision_reason = $3 WHERE id = $1",
      [id, ctx.actor.id, reason],
    );
    await notify([req.requested_by], "correction.rejected", "Correction rejected",
      `${await nameOf(ctx.actor.id)} rejected the ${fmtCode(req.course_code)} change for ${await nameOf(req.student_id)}. Reason: ${reason}`,
      { correction: id, course: req.course_code, from: req.current_grade, to: req.proposed_grade });
    return { id, status: "rejected" };
  }
  try {
    await applyCorrection(await toRecords(ctx), {
      correctionId: id,
      enrollmentId: req.enrollment_id,
      oldGrade: req.current_grade,
      newGrade: req.proposed_grade,
      requestedBy: req.requested_by,
    });
  } catch {
    await db.query(
      "UPDATE correction.requests SET status = 'failed', decided_by = $2, decided_at = now(), decision_reason = 'could not be applied' WHERE id = $1",
      [id, ctx.actor.id],
    );
    await emitSoft(await toAudit(ctx), { action: "correction.apply_failed", outcome: "failure", target: `student:${req.student_id}`, details: { correction: id } });
    throw conflict("The correction could not be applied because the record changed. Nothing was modified.");
  }
  await db.query(
    "UPDATE correction.requests SET status = 'approved', decided_by = $2, decided_at = now(), decision_reason = $3 WHERE id = $1",
    [id, ctx.actor.id, reason ?? null],
  );
  const student = await nameOf(req.student_id);
  const [course] = await db.query<{ title: string }>("SELECT title FROM records.courses WHERE code = $1", [req.course_code]);
  await notify([req.requested_by], "correction.approved", "Correction approved",
    `${student}'s ${fmtCode(req.course_code)} grade is now ${req.proposed_grade} (was ${req.current_grade}). Approved by ${await nameOf(ctx.actor.id)}.`,
    { correction: id, course: req.course_code, from: req.current_grade, to: req.proposed_grade, student });
  await notify([req.student_id], "grade.changed", "Your grade has been updated",
    `${course?.title ?? fmtCode(req.course_code)} (${fmtCode(req.course_code)}), ${req.term}`,
    { course: req.course_code, title: course?.title, term: req.term, from: req.current_grade, to: req.proposed_grade });
  return { id, status: "approved" };
}
