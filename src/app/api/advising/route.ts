import { gateway } from "@/server/gateway/http";
import { listAdvising, createAdvising } from "@/server/records";
import { AdvisingBody } from "@/server/validation";

export const GET = gateway("advising.list", async (g) => listAdvising(await g.to("records")));
export const POST = gateway("advising.create", async (g) => {
  const b = await g.body(AdvisingBody);
  return createAdvising(await g.to("records"), b.topic, b.message);
});
