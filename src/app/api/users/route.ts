import { gateway } from "@/server/gateway/http";
import { callIdp } from "@/server/gateway/idpClient";

export const GET = gateway("users.list", async () => {
  const r = await callIdp<{ accounts: unknown[] }>("directory", {});
  return r.accounts;
});
