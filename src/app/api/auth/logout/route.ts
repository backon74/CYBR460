import { gateway } from "@/server/gateway/http";
import { logout } from "@/server/gateway/auth";

export const POST = gateway("auth.logout", logout);
