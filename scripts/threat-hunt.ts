/** Offline threat hunt (PR2 4.8): prints H1 (record enumeration) and H2 (brute force then success) over the audit log. */
import { threatHunt } from "../src/server/audit";
import { mintServiceToken } from "../src/server/svc";

async function main() {
  const ctx = { svc: await mintServiceToken("ops", "audit"), requestId: "hunt-cli", actor: { id: "AUD-CLI", roles: ["auditor"] } };
  const r = await threatHunt(ctx);
  console.log(`events scanned: ${r.eventsScanned}`);
  console.log("\nH1  actor     denials  distinct  max/10min  flagged  SR09-alert  enum-alert");
  for (const a of r.h1) console.log(`    ${a.actor.padEnd(9)} ${String(a.denials).padStart(7)} ${String(a.distinctTargets).padStart(9)} ${String(a.maxDistinctIn10Min).padStart(10)}  ${a.flagged ? "yes" : "no "}      ${a.sr09Alert ? "yes" : "no "}         ${a.enumerationAlert ? "yes" : "no"}`);
  console.log("\nH2  username            failures  succeeded at");
  for (const h of r.h2) console.log(`    ${h.username.padEnd(18)} ${String(h.failures).padStart(9)}  ${h.succeededAt}`);
}
main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
