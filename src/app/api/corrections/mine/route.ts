import { gateway } from "@/server/gateway/http";
import { list } from "@/server/correction";

export const GET = gateway("corrections.mine", async (g) => list(await g.to("correction"), "mine"));
