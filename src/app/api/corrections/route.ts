import { gateway } from "@/server/gateway/http";
import { submit } from "@/server/correction";
import { CorrectionBody } from "@/server/validation";

export const POST = gateway("corrections.submit", async (g) => submit(await g.to("correction"), await g.body(CorrectionBody)));
