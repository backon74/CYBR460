import "server-only";
import { db } from "../db";

/**
 * Login throttling (SR05, T05), stored in Postgres so every serverless instance shares it
 * (fixes PR2 residual risk R8, the in-memory limiter that reset on restart).
 * The per-username bucket is keyed on the typed username whether or not the account exists,
 * so lockout behaviour reveals nothing about which usernames are real.
 */
export const USER_LIMIT = 5;
export const IP_LIMIT = 20;
export const MFA_LIMIT = 5;
export const WINDOW_S = 300;

export async function failures(bucket: string, windowS = WINDOW_S) {
  const [r] = await db.query<{ n: string }>(
    "SELECT count(*) AS n FROM gateway.login_attempts WHERE bucket = $1 AND NOT ok AND at > now() - make_interval(secs => $2)",
    [bucket, windowS],
  );
  return Number(r.n);
}

export async function record(bucket: string, ok: boolean) {
  await db.query("INSERT INTO gateway.login_attempts (bucket, ok) VALUES ($1, $2)", [bucket, ok]);
  if (ok) await db.query("DELETE FROM gateway.login_attempts WHERE bucket = $1 AND NOT ok", [bucket]);
  if (Math.random() < 0.05) await db.query("DELETE FROM gateway.login_attempts WHERE at < now() - interval '1 day'");
}
