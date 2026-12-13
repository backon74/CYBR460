import { gateway } from "@/server/gateway/http";
import { stats } from "@/server/audit";

export const GET = gateway("audit.stats", async (g) => stats(await g.to("audit")));
