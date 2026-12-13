import { gateway } from "@/server/gateway/http";
import { threatHunt } from "@/server/audit";

export const GET = gateway("audit.hunt", async (g) => threatHunt(await g.to("audit")));
