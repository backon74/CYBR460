/**
 * Creates the schema (idempotent) and seeds synthetic demo data if the database is empty.
 * Runs automatically during `npm run build` (Vercel) and manually via `npm run db:setup`.
 *   --reset   drop every schema first (destroys all data, including the audit log). Local/demo use only.
 */
import { driver, applySchema } from "../src/server/db";
import { RESET_SQL } from "../src/server/schema";
import { seed } from "../src/server/seed";

async function main() {
  if (process.env.VERCEL && !process.env.DATABASE_URL) {
    console.warn("[setup-db] DATABASE_URL is not set: skipping. The app will fall back to an ephemeral database.");
    return;
  }
  const d = await driver();
  console.log(`[setup-db] driver: ${d.kind}`);
  if (process.argv.includes("--reset")) {
    if (process.env.VERCEL) throw new Error("--reset is refused during a Vercel build");
    for (const s of RESET_SQL) await d.query(s);
    console.log("[setup-db] schemas dropped");
  }
  await applySchema(d);
  console.log("[setup-db] schema ready");
  console.log("[setup-db] seed:", JSON.stringify(await seed()));
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error("[setup-db] failed:", e.message);
    process.exit(1);
  },
);
