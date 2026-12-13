/**
 * Creates the schema (idempotent) and seeds synthetic demo data.
 * Runs automatically during `npm run build` (Vercel) and manually via `npm run db:setup`.
 * If the stored seed version differs from SEED_VERSION in src/server/seed.ts, the demo database is
 * dropped and reseeded, so data-model changes reach the live demo on the next deploy.
 *   --reset   drop every schema first (local use; refused during a Vercel build).
 */
import { driver, applySchema } from "../src/server/db";
import { RESET_SQL } from "../src/server/schema";
import { seed, SEED_VERSION } from "../src/server/seed";

async function main() {
  if (process.env.VERCEL && !process.env.DATABASE_URL) {
    console.warn("[setup-db] DATABASE_URL is not set: skipping. The app will fall back to an ephemeral database.");
    return;
  }
  const d = await driver();
  console.log(`[setup-db] driver: ${d.kind}`);
  let reset = process.argv.includes("--reset");
  if (reset && process.env.VERCEL) throw new Error("--reset is refused during a Vercel build");
  if (!reset) {
    const [exists] = await d.query<{ ok: boolean }>("SELECT to_regclass('idp.accounts') IS NOT NULL AS ok");
    if (exists?.ok) {
      const [meta] = await d.query<{ ok: boolean }>("SELECT to_regclass('ops.meta') IS NOT NULL AS ok");
      const version = meta?.ok ? (await d.query<{ value: string }>("SELECT value FROM ops.meta WHERE key = 'seed_version'"))[0]?.value : undefined;
      if (version !== SEED_VERSION) {
        console.log(`[setup-db] seed version ${version ?? "none"} -> ${SEED_VERSION}: rebuilding the demo database`);
        reset = true;
      }
    }
  }
  if (reset) {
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
