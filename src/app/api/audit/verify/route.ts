import { gateway } from "@/server/gateway/http";
import { z } from "zod";
import { verifyChain } from "@/server/audit";
import { emitSoft } from "@/server/audit";

export const POST = gateway("audit.verify", async (g) => {
  const { simulateTamperSeq } = await g.body(z.strictObject({ simulateTamperSeq: z.number().int().positive().optional() }));
  const r = await verifyChain(await g.to("audit"), { simulateTamperSeq });
  await emitSoft(await g.to("audit"), { action: "audit.verified", outcome: r.simulated ? "info" : r.ok ? "success" : "failure", details: { count: r.count, simulated: r.simulated, brokenAt: r.brokenAt ?? null } });
  return r;
});
