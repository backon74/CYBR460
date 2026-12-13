import { gateway } from "@/server/gateway/http";
import { z } from "zod";
import { respondAdvising } from "@/server/records";
import { AdvisingResponseBody } from "@/server/validation";

export const POST = gateway("advising.respond", async (g) => {
  const id = z.string().regex(/^[a-f0-9]{24}$/).parse(g.params.id);
  const { response } = await g.body(AdvisingResponseBody);
  await respondAdvising(await g.to("records"), id, response);
  return { ok: true };
});
