import "server-only";
import { db } from "./db";
import { acceptServiceToken, forward, type Ctx } from "./svc";
import { activeFault } from "./faults";
import { emit, emitSoft, AuditUnavailableError } from "./audit";
import { forbidden, notFound, unavailable } from "./errors";
import { notify, nameOf } from "./notify";

/**
 * Policy Decision Point (DD01, pattern: PDP/PEP). Services enforce; this module decides.
 * Deny by default: any action without an explicit rule below is refused, and any error while
 * deciding (including the PDP being unavailable) is a denial — never an allow (fail securely).
 */
export type Action =
  | "record.read"
  | "advisees.list"
  | "note.read"
  | "note.create"
  | "advising.create"
  | "advising.respond"
  | "correction.submit"
  | "correction.read"
  | "correction.decide"
  | "assignment.manage"
  | "audit.read"
  | "alert.manage"
  | "ops.fault"
  | "mfa.reset";

export interface Resource {
  studentId?: string;
  correctionRequestedBy?: string;
}

export interface Decision {
  allow: boolean;
  reason: string;
}

export class PdpUnavailableError extends Error {}

async function isAssigned(advisorId: string, studentId: string) {
  const r = await db.query<{ ok: boolean }>(
    "SELECT true AS ok FROM authz.assignments WHERE advisor_id = $1 AND student_id = $2 AND active",
    [advisorId, studentId],
  );
  return r.length === 1;
}

async function evaluate(subject: Ctx["actor"], action: Action, res: Resource): Promise<Decision> {
  const has = (r: string) => subject.roles.includes(r);
  const allow = (reason: string): Decision => ({ allow: true, reason });
  const deny = (reason: string): Decision => ({ allow: false, reason });

  switch (action) {
    case "record.read":
      if (!res.studentId) return deny("no_resource");
      if (has("student") && subject.id === res.studentId) return allow("owner");
      if (has("advisor") && (await isAssigned(subject.id, res.studentId))) return allow("active_assignment");
      if (has("registrar")) return allow("registrar_verification");
      return deny(has("advisor") ? "not_assigned" : "not_owner");
    case "note.read":
    case "note.create":
    case "advising.respond":
    case "correction.submit":
      if (!res.studentId) return deny("no_resource");
      if (has("advisor") && (await isAssigned(subject.id, res.studentId))) return allow("active_assignment");
      return deny("not_assigned");
    case "advisees.list":
      return has("advisor") ? allow("role") : deny("role");
    case "advising.create":
      return has("student") && subject.id === res.studentId ? allow("owner") : deny("not_owner");
    case "correction.read":
      if (has("registrar")) return allow("role");
      if (has("advisor") && res.correctionRequestedBy === subject.id) return allow("requester");
      return deny("not_requester");
    case "correction.decide":
      if (!has("registrar")) return deny("role");
      if (!res.correctionRequestedBy) return deny("no_resource");
      // Separation of duties (SR03, ARF-03): a dual-role user can never decide their own request.
      if (res.correctionRequestedBy === subject.id) return deny("separation_of_duties");
      return allow("registrar");
    case "assignment.manage":
      return has("registrar") ? allow("role") : deny("role");
    case "audit.read":
    case "alert.manage":
    case "ops.fault":
    case "mfa.reset":
      return has("auditor") ? allow("role") : deny("role");
    default:
      return deny("no_rule");
  }
}

export async function decide(ctx: Ctx, action: Action, res: Resource = {}): Promise<Decision> {
  await acceptServiceToken(ctx.svc, "authz");
  let d: Decision;
  try {
    if ((await activeFault("pdp")) === "outage") throw new PdpUnavailableError("pdp unavailable");
    d = await evaluate(ctx.actor, action, res);
  } catch (e) {
    d = { allow: false, reason: e instanceof PdpUnavailableError ? "pdp_unavailable" : "pdp_error" };
  }
  if (!d.allow) {
    const unavailable = d.reason === "pdp_unavailable" || d.reason === "pdp_error";
    // Outage denials are recorded separately so they do not count toward a user's SR09 anomaly score.
    await emitSoft(await forward(ctx, "authz", "audit"), {
      action: unavailable ? "authz.unavailable" : "authz.denied",
      outcome: unavailable ? "error" : "denied",
      target: res.studentId ? `student:${res.studentId}` : action,
      details: { action, reason: d.reason },
    });
  }
  return d;
}

/* -------- Policy information management: advisor assignments (registrar, privileged) -------- */
export async function listAssignments(ctx: Ctx) {
  await acceptServiceToken(ctx.svc, "authz");
  const d = await decide(ctx, "assignment.manage");
  if (!d.allow) throw forbidden();
  const assignments = await db.query(
    `SELECT x.advisor_id, adv.display_name AS advisor_name, x.student_id, st.display_name AS student_name,
            x.active, x.assigned_at, x.revoked_at
       FROM authz.assignments x JOIN idp.accounts adv ON adv.subject = x.advisor_id JOIN idp.accounts st ON st.subject = x.student_id
      ORDER BY st.display_name`,
  );
  const advisors = await db.query(
    "SELECT subject AS id, display_name AS name FROM idp.accounts WHERE 'advisor' = ANY(roles) ORDER BY display_name",
  );
  const students = await db.query(
    "SELECT subject AS id, display_name AS name FROM idp.accounts WHERE 'student' = ANY(roles) ORDER BY display_name",
  );
  return { assignments, advisors, students };
}

export async function setAssignment(ctx: Ctx, advisorId: string, studentId: string, active: boolean) {
  await acceptServiceToken(ctx.svc, "authz");
  const d = await decide(ctx, "assignment.manage");
  if (!d.allow) throw forbidden();
  const ok = await db.query(
    "SELECT 1 FROM idp.accounts a, idp.accounts s WHERE a.subject = $1 AND 'advisor' = ANY(a.roles) AND s.subject = $2 AND 'student' = ANY(s.roles)",
    [advisorId, studentId],
  );
  if (!ok.length) throw notFound();
  try {
    await emit(await forward(ctx, "authz", "audit"), {
      action: active ? "assignment.granted" : "assignment.revoked",
      outcome: "success",
      target: `student:${studentId}`,
      details: { advisor: advisorId },
    });
  } catch (e) {
    if (e instanceof AuditUnavailableError) throw unavailable();
    throw e;
  }
  if (active) {
    // A student has one active advisor: granting a new one revokes the previous assignment.
    await db.tx(async (q) => {
      await q.query(
        "UPDATE authz.assignments SET active = false, revoked_at = now(), revoked_by = $2 WHERE student_id = $1 AND active AND advisor_id <> $3",
        [studentId, ctx.actor.id, advisorId],
      );
      await q.query(
        `INSERT INTO authz.assignments (advisor_id, student_id, active, assigned_by) VALUES ($1,$2,true,$3)
         ON CONFLICT (advisor_id, student_id) DO UPDATE SET active = true, assigned_at = now(), assigned_by = $3, revoked_at = NULL, revoked_by = NULL`,
        [advisorId, studentId, ctx.actor.id],
      );
    });
  } else {
    await db.query(
      "UPDATE authz.assignments SET active = false, revoked_at = now(), revoked_by = $3 WHERE advisor_id = $1 AND student_id = $2 AND active",
      [advisorId, studentId, ctx.actor.id],
    );
  }
  await notify([advisorId], "assignment.changed", active ? "New advisee assigned" : "Advisee removed",
    `${await nameOf(studentId)} ${active ? "is now assigned to you" : "is no longer assigned to you. Their record is closed to you from now on"}.`, { student: studentId });
}
