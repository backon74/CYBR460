import { gateway } from "@/server/gateway/http";
import { list } from "@/server/correction";

export const GET = gateway("corrections.queue", async (g) => {
  const scope = new URL(g.req.url).searchParams.get("scope") === "decided" ? "decided" : "queue";
  return list(await g.to("correction"), scope);
});
