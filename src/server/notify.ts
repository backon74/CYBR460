import "server-only";
import { db, type Q } from "./db";

/**
 * In-app notifications: each important event tells exactly the people it concerns (the student whose
 * grade changed, the advisor whose request was decided, the registrars, the auditors). They contain no
 * more than the recipient may already see, and they stay unread until the recipient dismisses them,
 * so someone who was signed out sees them at their next sign-in.
 */
export type Kind =
  | "grade.changed" | "correction.new" | "correction.approved" | "correction.rejected" | "correction.closed"
  | "advising.new" | "advising.reply" | "alert.raised" | "assignment.changed";

export async function notify(userIds: string[], kind: Kind, title: string, body: string, data: Record<string, unknown> = {}, q: Q = db) {
  for (const u of [...new Set(userIds)])
    await q.query("INSERT INTO ops.notifications (user_id, kind, title, body, data) VALUES ($1,$2,$3,$4,$5::jsonb)", [u, kind, title, body, JSON.stringify(data)]);
}

export async function notifyRole(role: "registrar" | "auditor", kind: Kind, title: string, body: string, data: Record<string, unknown> = {}, opts: { except?: string; q?: Q } = {}) {
  const q = opts.q ?? db;
  await q.query(
    `INSERT INTO ops.notifications (user_id, kind, title, body, data)
     SELECT subject, $2, $3, $4, $5::jsonb FROM idp.accounts WHERE $1 = ANY(roles) AND subject <> $6`,
    [role, kind, title, body, JSON.stringify(data), opts.except ?? ""],
  );
}

export async function listFor(userId: string) {
  return db.query(
    `SELECT id, kind, title, body, data, created_at, read_at FROM ops.notifications
      WHERE user_id = $1 AND (read_at IS NULL OR created_at > now() - interval '3 days')
      ORDER BY created_at DESC LIMIT 30`,
    [userId],
  );
}

export async function markRead(userId: string, ids: number[] | "all") {
  if (ids === "all") await db.query("UPDATE ops.notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", [userId]);
  else await db.query("UPDATE ops.notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::bigint[]) AND read_at IS NULL", [userId, ids]);
}

export async function nameOf(id: string) {
  const [r] = await db.query<{ n: string; h: string | null }>("SELECT display_name AS n, honorific AS h FROM idp.accounts WHERE subject = $1", [id]);
  return r ? (r.h ? `${r.h} ${r.n}` : r.n) : id;
}
