import { gateway } from "@/server/gateway/http";
import { verifyMfa } from "@/server/gateway/auth";

export const POST = gateway("auth.mfa.verify", verifyMfa);
