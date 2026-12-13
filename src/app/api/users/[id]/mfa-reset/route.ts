import { gateway } from "@/server/gateway/http";
import { callIdp } from "@/server/gateway/idpClient";
import { requireStepUp } from "@/server/gateway/auth";
import { emit } from "@/server/audit";
import { SubjectId, TotpCode } from "@/server/validation";
import { z } from "zod";
import { AppError } from "@/server/errors";

/** Privileged: the security officer re-arms MFA enrollment for a user who lost their phone. Requires step-up. */
export const POST = gateway("users.mfa.reset", async (g) => {
  const subject = SubjectId.parse(g.params.id);
  const { code } = await g.body(z.strictObject({ code: TotpCode }));
  if (subject === g.session!.sub) throw new AppError(403, "self_reset", "You can't reset your own second factor. Ask another security officer.");
  await requireStepUp(g, code, "mfa.reset");
  await emit(await g.to("audit"), { action: "mfa.reset", outcome: "success", target: subject });
  await callIdp("reset-mfa", { subject });
  return { ok: true };
});
