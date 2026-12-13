import "server-only";
import { db } from "./db";

/**
 * Fault injection for the resilience lab (SR07, TC19-TC22). Flags live in the database so every
 * serverless instance sees the same state, and they expire on their own (default 120 s), so a
 * demo can never leave the system broken.
 */
export type FaultTarget = "idp" | "pdp" | "audit";
export const IDP_MODES = ["outage", "timeout", "malformed", "forged"] as const;
export type IdpMode = (typeof IDP_MODES)[number];

export async function activeFault(target: FaultTarget): Promise<string | null> {
  const rows = await db.query<{ mode: string }>(
    "SELECT mode FROM ops.faults WHERE target = $1 AND expires_at > now()",
    [target],
  );
  return rows[0]?.mode ?? null;
}

export async function setFault(target: FaultTarget, mode: string, setBy: string, seconds = 120) {
  await db.query(
    `INSERT INTO ops.faults (target, mode, set_by, expires_at) VALUES ($1, $2, $3, now() + make_interval(secs => $4))
     ON CONFLICT (target) DO UPDATE SET mode = EXCLUDED.mode, set_by = EXCLUDED.set_by, expires_at = EXCLUDED.expires_at`,
    [target, mode, setBy, seconds],
  );
}

export async function clearFault(target: FaultTarget) {
  await db.query("DELETE FROM ops.faults WHERE target = $1", [target]);
}

export async function listFaults() {
  return db.query<{ target: string; mode: string; set_by: string; expires_at: Date }>(
    "SELECT target, mode, set_by, expires_at FROM ops.faults WHERE expires_at > now() ORDER BY target",
  );
}
