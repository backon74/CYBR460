import { gateway } from "@/server/gateway/http";
import { decideCorrection } from "@/server/correction";
import { requireStepUp } from "@/server/gateway/auth";
import { CorrectionId, DecisionBody } from "@/server/validation";

/** Privileged action: registrar role (gateway) + SoD (PDP) + fresh second factor (step-up). */
export const POST = gateway("corrections.decide", async (g) => {
  const id = CorrectionId.parse(g.params.id);
  const b = await g.body(DecisionBody);
  await requireStepUp(g, b.code, "correction.decide");
  return decideCorrection(await g.to("correction"), id, b.decision, b.reason);
});
