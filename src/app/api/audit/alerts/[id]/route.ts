import { gateway } from "@/server/gateway/http";
import { updateAlert, emitSoft } from "@/server/audit";
import { AlertId, AlertUpdateBody } from "@/server/validation";
import { conflict } from "@/server/errors";

export const POST = gateway("audit.alert.update", async (g) => {
  const id = AlertId.parse(g.params.id);
  const b = await g.body(AlertUpdateBody);
  if (!(await updateAlert(await g.to("audit"), id, b.status, b.note))) throw conflict("This alert is already resolved.");
  await emitSoft(await g.to("audit"), { action: `alert.${b.status}`, outcome: "success", target: id });
  return { ok: true };
});
