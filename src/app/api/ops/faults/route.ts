import { gateway } from "@/server/gateway/http";
import { listFaults, setFault, clearFault } from "@/server/faults";
import { controlIdp } from "@/server/gateway/idpClient";
import { emit } from "@/server/audit";
import { FaultBody } from "@/server/validation";
import { AppError } from "@/server/errors";

export const GET = gateway("ops.faults", async () => listFaults());
export const POST = gateway("ops.faults", async (g) => {
  const { target, mode } = await g.body(FaultBody);
  if (target !== "idp" && !["outage", "off"].includes(mode))
    throw new AppError(422, "invalid_mode", "This component only supports an outage simulation.");
  // Recorded before it takes effect: turning on an audit outage must still leave a trace.
  await emit(await g.to("audit"), { action: "ops.fault_injection", outcome: "success", target, details: { mode, expires_in_s: mode === "off" ? 0 : 120 } });
  if (target === "idp") await controlIdp(mode, g.session!.sub);
  else if (mode === "off") await clearFault(target);
  else await setFault(target, mode, g.session!.sub);
  return listFaults();
});
