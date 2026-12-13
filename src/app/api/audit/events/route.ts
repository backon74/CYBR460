import { gateway } from "@/server/gateway/http";
import { z } from "zod";
import { listEvents } from "@/server/audit";

const Q = z.strictObject({
  action: z.string().regex(/^[a-z_.]{1,40}$/).optional(),
  outcome: z.enum(["success", "denied", "failure", "error", "info"]).optional(),
  actor: z.string().regex(/^[A-Za-z0-9]{3,12}$/).optional(),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const GET = gateway("audit.events", async (g) => {
  const q = Q.parse(Object.fromEntries(new URL(g.req.url).searchParams));
  return listEvents(await g.to("audit"), q);
});
