import { gateway } from "@/server/gateway/http";
import { listAdvisees } from "@/server/records";

export const GET = gateway("advisees.list", async (g) => listAdvisees(await g.to("records")));
