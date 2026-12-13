import { z } from "zod";
import { gateway } from "@/server/gateway/http";
import { listFor, markRead } from "@/server/notify";

export const GET = gateway("notifications", async (g) => listFor(g.session!.sub));
export const POST = gateway("notifications", async (g) => {
  const b = await g.body(z.strictObject({ ids: z.array(z.number().int().positive()).max(50).optional(), all: z.literal(true).optional() }));
  await markRead(g.session!.sub, b.all ? "all" : (b.ids ?? []));
  return { ok: true };
});
