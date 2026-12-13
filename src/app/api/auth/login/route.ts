import { gateway } from "@/server/gateway/http";
import { login } from "@/server/gateway/auth";

export const POST = gateway("auth.login", login);
