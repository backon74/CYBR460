import { gateway } from "@/server/gateway/http";
import { enrollStart, enrollConfirm } from "@/server/gateway/auth";

export const GET = gateway("auth.mfa.enroll", enrollStart);
export const POST = gateway("auth.mfa.enroll", enrollConfirm);
