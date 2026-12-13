import { gateway } from "@/server/gateway/http";
import { listAlerts } from "@/server/audit";

export const GET = gateway("audit.alerts", async (g) => listAlerts(await g.to("audit")));
