import { redirect } from "next/navigation";
import { getSession } from "@/server/gateway/session";
import { demoMfaBypass } from "@/server/config";
import { AppShell } from "./AppShell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await getSession();
  if (!s) redirect("/login?expired=1");
  return <AppShell user={{ id: s.sub, name: s.name, honorific: s.honorific, roles: s.roles, exp: s.exp, demoCode: demoMfaBypass() }}>{children}</AppShell>;
}
