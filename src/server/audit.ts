import "server-only";
import { db, type Q } from "./db";
import { hmacHex, randomId } from "./crypto";
import { acceptServiceToken, type Ctx } from "./svc";
import { activeFault } from "./faults";

/**
 * Audit service (SR04, SR09, T04, T10).
 *  - Every event is chained: hash = HMAC-SHA256(key, prev_hash || canonical(event)).
 *    Editing or deleting any row breaks every later link; /verify recomputes the chain.
 *  - The table is append-only at the database level (UPDATE/DELETE/TRUNCATE triggers).
 *  - Detail fields whose names look like secrets are redacted before they are written.
 *  - The anomaly detector runs inside the same transaction as the event that triggers it.
 */
export class AuditUnavailableError extends Error {}

export interface AuditEvent {
  action: string;
  outcome: "success" | "denied" | "failure" | "error" | "info";
  target?: string | null;
  details?: Record<string, unknown>;
}

const GENESIS = "0".repeat(64);
const SECRET_KEY = /pass|token|secret|cookie|authorization|totp|recovery|session|^otp$|^code$|^mfa_code$/i;

export function redact(details: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (SECRET_KEY.test(k)) out[k] = "[redacted]";
    else if (v && typeof v === "object" && !Array.isArray(v)) out[k] = redact(v as Record<string, unknown>);
    else if (typeof v === "string") out[k] = v.slice(0, 300);
    else out[k] = v;
  }
  return out;
}

function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
}

interface StoredEvent {
  seq: number | string;
  at: Date | string;
  request_id: string;
  actor: string;
  actor_role: string | null;
  action: string;
  outcome: string;
  target: string | null;
  details: Record<string, unknown>;
  ip: string | null;
  prev_hash: string;
  hash: string;
}

function eventHash(prev: string, e: Omit<StoredEvent, "seq" | "hash" | "prev_hash">): string {
  const body = canonical({
    at: new Date(e.at).toISOString(),
    request_id: e.request_id,
    actor: e.actor,
    actor_role: e.actor_role,
    action: e.action,
    outcome: e.outcome,
    target: e.target,
    details: e.details,
    ip: e.ip,
  });
  return hmacHex("audit:hash-chain", `${prev}|${body}`);
}

export async function emit(ctx: Ctx, ev: AuditEvent, opts: { at?: Date } = {}): Promise<void> {
  await acceptServiceToken(ctx.svc, "audit");
  if ((await activeFault("audit")) === "outage") throw new AuditUnavailableError("audit service unavailable");
  const at = opts.at ?? new Date();
  const row = {
    at,
    request_id: ctx.requestId,
    actor: ctx.actor.id,
    actor_role: ctx.actor.roles.join(",") || null,
    action: ev.action,
    outcome: ev.outcome,
    target: ev.target ?? null,
    details: redact(ev.details),
    ip: ctx.ip ?? null,
  };
  await db.tx(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(724460)");
    const last = await q.query<{ hash: string }>("SELECT hash FROM audit.events ORDER BY seq DESC LIMIT 1");
    const prev = last[0]?.hash ?? GENESIS;
    const hash = eventHash(prev, row);
    await q.query(
      `INSERT INTO audit.events (at, request_id, actor, actor_role, action, outcome, target, details, ip, prev_hash, hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11)`,
      [at.toISOString(), row.request_id, row.actor, row.actor_role, row.action, row.outcome, row.target, JSON.stringify(row.details), row.ip, prev, hash],
    );
    await detect(q, row.actor, ev, at);
  });
}

/** Non-critical events (e.g. a successful read) must not block the user if audit is down; privileged ones use emit() and fail closed. */
export async function emitSoft(ctx: Ctx, ev: AuditEvent): Promise<boolean> {
  try {
    await emit(ctx, ev);
    return true;
  } catch (e) {
    console.warn(`[audit] non-critical event not recorded (${ev.action}): ${(e as Error).message}`);
    return false;
  }
}

/* ------------------------------- Anomaly detection (SR09) ------------------------------- */
const WINDOW_S = 600;
export const DENIAL_THRESHOLD = 5;
export const ENUMERATION_THRESHOLD = 3;

const RULES = {
  REPEATED_AUTHORIZATION_DENIALS: {
    severity: "HIGH",
    suggested:
      "Every request was already refused and nothing was disclosed. Review the actor's denied requests, contact the account owner, and suspend the account if the probing was deliberate.",
  },
  RECORD_ENUMERATION: {
    severity: "MEDIUM",
    suggested:
      "The actor requested several different students' records. Confirm whether this matches a legitimate task; if not, treat as an IDOR probe (CWE-639) and escalate.",
  },
  BRUTE_FORCE_THEN_SUCCESS: {
    severity: "MEDIUM",
    suggested:
      "Several failed sign-ins were followed by a success (MITRE ATT&CK T1110). Confirm with the account owner that the sign-in was theirs; reset password and MFA if not.",
  },
} as const;
type Rule = keyof typeof RULES;

async function detect(q: Q, actor: string, ev: AuditEvent, at: Date) {
  if (ev.action === "authz.denied" && ev.outcome === "denied") {
    const [c] = await q.query<{ n: string; targets: string }>(
      `SELECT count(*) AS n, count(DISTINCT target) FILTER (WHERE target LIKE 'student:%') AS targets
         FROM audit.events WHERE actor = $1 AND action = 'authz.denied'
          AND at > $2::timestamptz - make_interval(secs => $3) AND at <= $2::timestamptz`,
      [actor, at.toISOString(), WINDOW_S],
    );
    const n = Number(c.n), targets = Number(c.targets);
    if (n >= DENIAL_THRESHOLD)
      await raise(q, "REPEATED_AUTHORIZATION_DENIALS", actor, n, targets, at,
        `${n} authorization denials in the last 10 minutes`);
    if (targets >= ENUMERATION_THRESHOLD)
      await raise(q, "RECORD_ENUMERATION", actor, n, targets, at,
        `Requests for ${targets} different students' records were denied within 10 minutes`);
  }
  if (ev.action === "auth.success") {
    const username = String(ev.details?.username ?? "");
    const [c] = await q.query<{ n: string }>(
      `SELECT count(*) AS n FROM audit.events WHERE action = 'auth.failure' AND details->>'username' = $1
          AND at > $2::timestamptz - interval '15 minutes' AND at <= $2::timestamptz`,
      [username, at.toISOString()],
    );
    const n = Number(c.n);
    if (n >= 3) await raise(q, "BRUTE_FORCE_THEN_SUCCESS", actor, n, 0, at, `${n} failed sign-ins for ${username} followed by a successful sign-in`);
  }
}

async function raise(q: Q, rule: Rule, actor: string, count: number, targets: number, at: Date, summary: string) {
  const existing = await q.query<{ id: string }>(
    `SELECT id FROM audit.alerts WHERE rule = $1 AND actor = $2 AND status <> 'resolved'
        AND last_seen > $3::timestamptz - make_interval(secs => $4) ORDER BY last_seen DESC LIMIT 1`,
    [rule, actor, at.toISOString(), WINDOW_S],
  );
  if (existing[0]) {
    await q.query(
      `UPDATE audit.alerts SET event_count = GREATEST(event_count, $2), distinct_targets = GREATEST(distinct_targets, $3), last_seen = $4, summary = $5 WHERE id = $1`,
      [existing[0].id, count, targets, at.toISOString(), summary],
    );
    return;
  }
  const id = `ALR-${randomId(4).toUpperCase()}`;
  const r = RULES[rule];
  await q.query(
    `INSERT INTO audit.alerts (id, rule, severity, actor, event_count, distinct_targets, first_seen, last_seen, summary, suggested_action)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9)`,
    [id, rule, r.severity, actor, count, targets, at.toISOString(), summary, r.suggested],
  );
  await q.query(
    `INSERT INTO audit.escalations (alert_id, addressed_to, message) VALUES ($1, 'security-data-protection-officer', $2)`,
    [id, `${r.severity} alert ${id} for ${actor}: ${summary}`],
  );
  // Same transaction as the event: every security officer is told at once.
  await q.query(
    `INSERT INTO ops.notifications (user_id, kind, title, body, data)
     SELECT subject, 'alert.raised', $1, $2, $3::jsonb FROM idp.accounts WHERE 'auditor' = ANY(roles)`,
    [r.severity === "HIGH" ? "High alert: suspicious activity" : "Alert: suspicious activity", `${summary} (account ${actor}).`, JSON.stringify({ alert: id, severity: r.severity })],
  );
}

/* --------------------------------- Read side (auditor) --------------------------------- */
export async function listEvents(ctx: Ctx, f: { action?: string; outcome?: string; actor?: string; before?: number; limit?: number }) {
  await acceptServiceToken(ctx.svc, "audit");
  const params: unknown[] = [];
  const where: string[] = [];
  if (f.action) { params.push(`${f.action}%`); where.push(`action LIKE $${params.length}`); }
  if (f.outcome) { params.push(f.outcome); where.push(`outcome = $${params.length}`); }
  if (f.actor) { params.push(f.actor); where.push(`actor = $${params.length}`); }
  if (f.before) { params.push(f.before); where.push(`seq < $${params.length}`); }
  params.push(Math.min(f.limit ?? 100, 200));
  // Only the WHERE fragments chosen above (fixed strings with numbered placeholders) are concatenated; all values are bound.
  return db.query(
    `SELECT seq, at, request_id, actor, actor_role, action, outcome, target, details, ip, prev_hash, hash
       FROM audit.events ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY seq DESC LIMIT $${params.length}`,
    params,
  );
}

export async function ownRecentEvents(ctx: Ctx, limit = 8) {
  await acceptServiceToken(ctx.svc, "audit");
  return db.query(
    `SELECT seq, at, action, outcome, ip FROM audit.events WHERE actor = $1 AND action LIKE 'auth.%' ORDER BY seq DESC LIMIT $2`,
    [ctx.actor.id, limit],
  );
}

export interface VerifyResult {
  ok: boolean;
  count: number;
  headHash: string;
  brokenAt?: number;
  reason?: string;
  simulated?: boolean;
  ms: number;
}

export async function verifyChain(ctx: Ctx, opts: { simulateTamperSeq?: number } = {}): Promise<VerifyResult> {
  await acceptServiceToken(ctx.svc, "audit");
  const t0 = Date.now();
  const rows = await db.query<StoredEvent>(
    "SELECT seq, at, request_id, actor, actor_role, action, outcome, target, details, ip, prev_hash, hash FROM audit.events ORDER BY seq ASC",
  );
  let prev = GENESIS;
  for (const r0 of rows) {
    // Simulation works on an in-memory copy only; the stored table is append-only and is never modified.
    const r = Number(r0.seq) === opts.simulateTamperSeq ? { ...r0, details: { ...r0.details, tampered: true } } : r0;
    if (r.prev_hash !== prev)
      return { ok: false, count: rows.length, headHash: prev, brokenAt: Number(r.seq), reason: "link to previous event is broken (row deleted or reordered)", simulated: !!opts.simulateTamperSeq, ms: Date.now() - t0 };
    const h = eventHash(prev, r);
    if (h !== r.hash)
      return { ok: false, count: rows.length, headHash: prev, brokenAt: Number(r.seq), reason: "event content does not match its hash (row edited)", simulated: !!opts.simulateTamperSeq, ms: Date.now() - t0 };
    prev = r.hash;
  }
  return { ok: true, count: rows.length, headHash: prev, simulated: !!opts.simulateTamperSeq, ms: Date.now() - t0 };
}

/** Demonstrates the database-level control: tries a real UPDATE and reports the trigger's refusal. */
export async function attemptAuditEdit(ctx: Ctx, seq: number): Promise<{ blocked: boolean; message: string }> {
  await acceptServiceToken(ctx.svc, "audit");
  try {
    await db.query("UPDATE audit.events SET outcome = 'success' WHERE seq = $1", [seq]);
    return { blocked: false, message: "UPDATE was accepted — append-only trigger is missing" };
  } catch (e) {
    return { blocked: true, message: (e as Error).message.slice(0, 160) };
  }
}

export async function listAlerts(ctx: Ctx) {
  await acceptServiceToken(ctx.svc, "audit");
  const alerts = await db.query(
    `SELECT a.*, (SELECT count(*) FROM audit.escalations e WHERE e.alert_id = a.id) AS escalations
       FROM audit.alerts a ORDER BY (status = 'resolved'), last_seen DESC LIMIT 100`,
  );
  return alerts;
}

export async function updateAlert(ctx: Ctx, id: string, status: "acknowledged" | "resolved", note: string) {
  await acceptServiceToken(ctx.svc, "audit");
  const rows = await db.query(
    `UPDATE audit.alerts SET status = $2, note = $3, updated_by = $4, updated_at = now() WHERE id = $1 AND status <> 'resolved' RETURNING id`,
    [id, status, note, ctx.actor.id],
  );
  return rows.length === 1;
}

/** Threat hunt (PR2 section 4.8), run live over the real audit table. */
export async function threatHunt(ctx: Ctx) {
  await acceptServiceToken(ctx.svc, "audit");
  const denials = await db.query<{ actor: string; target: string | null; at: Date }>(
    `SELECT actor, target, at FROM audit.events WHERE action = 'authz.denied' AND at > now() - interval '7 days' ORDER BY at`,
  );
  const alerts = await db.query<{ actor: string; rule: string }>("SELECT actor, rule FROM audit.alerts");
  const byActor = new Map<string, { at: number; target: string | null }[]>();
  for (const d of denials) {
    const list = byActor.get(d.actor) ?? [];
    list.push({ at: new Date(d.at).getTime(), target: d.target });
    byActor.set(d.actor, list);
  }
  const h1 = [...byActor.entries()].map(([actor, evs]) => {
    let maxDistinct = 0;
    for (let i = 0; i < evs.length; i++) {
      const s = new Set<string>();
      for (let j = i; j < evs.length && evs[j].at - evs[i].at <= WINDOW_S * 1000; j++)
        if (evs[j].target?.startsWith("student:")) s.add(evs[j].target!);
      maxDistinct = Math.max(maxDistinct, s.size);
    }
    return {
      actor,
      denials: evs.length,
      distinctTargets: new Set(evs.map((e) => e.target).filter((t) => t?.startsWith("student:"))).size,
      maxDistinctIn10Min: maxDistinct,
      flagged: maxDistinct >= 3,
      sr09Alert: alerts.some((a) => a.actor === actor && a.rule === "REPEATED_AUTHORIZATION_DENIALS"),
      enumerationAlert: alerts.some((a) => a.actor === actor && a.rule === "RECORD_ENUMERATION"),
    };
  });
  const auth = await db.query<{ action: string; username: string; at: Date }>(
    `SELECT action, details->>'username' AS username, at FROM audit.events
      WHERE action IN ('auth.failure','auth.success') AND at > now() - interval '7 days' ORDER BY at`,
  );
  const h2: { username: string; failures: number; succeededAt: string }[] = [];
  const fails = new Map<string, number[]>();
  for (const a of auth) {
    if (!a.username) continue;
    const t = new Date(a.at).getTime();
    if (a.action === "auth.failure") fails.set(a.username, [...(fails.get(a.username) ?? []), t]);
    else {
      const recent = (fails.get(a.username) ?? []).filter((x) => t - x <= 15 * 60 * 1000);
      if (recent.length >= 3) h2.push({ username: a.username, failures: recent.length, succeededAt: new Date(t).toISOString() });
      fails.set(a.username, []);
    }
  }
  return { h1, h2, eventsScanned: denials.length + auth.length };
}

export async function stats(ctx: Ctx) {
  await acceptServiceToken(ctx.svc, "audit");
  const [s] = await db.query<Record<string, string>>(
    `SELECT (SELECT count(*) FROM audit.events) AS events,
            (SELECT count(*) FROM audit.events WHERE action = 'authz.denied' AND at > now() - interval '24 hours') AS denials24h,
            (SELECT count(*) FROM audit.events WHERE action = 'auth.failure' AND at > now() - interval '24 hours') AS authfail24h,
            (SELECT count(*) FROM audit.alerts WHERE status = 'open') AS open_alerts`,
  );
  const hourly = await db.query<{ h: string; denied: string; ok: string }>(
    `SELECT to_char(g.hour, 'HH24') AS h,
            count(e.seq) FILTER (WHERE e.outcome IN ('denied','failure')) AS denied,
            count(e.seq) FILTER (WHERE e.outcome = 'success') AS ok
       FROM generate_series(date_trunc('hour', now()) - interval '23 hours', date_trunc('hour', now()), interval '1 hour') AS g(hour)
       LEFT JOIN audit.events e ON e.at >= g.hour AND e.at < g.hour + interval '1 hour'
      GROUP BY g.hour ORDER BY g.hour`,
  );
  return { ...s, hourly };
}
