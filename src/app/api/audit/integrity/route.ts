import { gateway } from "@/server/gateway/http";
import { attemptAuditEdit } from "@/server/audit";
import { TamperBody } from "@/server/validation";

export const POST = gateway("audit.integrity", async (g) => {
  const { seq } = await g.body(TamperBody);
  return attemptAuditEdit(await g.to("audit"), seq);
});
