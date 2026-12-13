import { gateway } from "@/server/gateway/http";
import { getRecord } from "@/server/records";
import { StudentId } from "@/server/validation";
import { forbidden } from "@/server/errors";

export const GET = gateway("record.read", async (g) => {
  const parsed = StudentId.safeParse(g.params.id);
  // A malformed ID is answered exactly like a record you may not see.
  if (!parsed.success) throw forbidden();
  return getRecord(await g.to("records"), parsed.data);
});
