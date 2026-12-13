"use client";
import { useUser, has } from "@/components/user";
import { StudentOverview } from "@/components/views/student";
import { AdvisorOverview, RegistrarQueue } from "@/components/views/staff";
import { SecurityConsole } from "@/components/views/console";

export default function Overview() {
  const u = useUser();
  if (has(u, "auditor")) return <SecurityConsole />;
  if (has(u, "advisor")) return <AdvisorOverview />;
  if (has(u, "registrar")) return <RegistrarQueue />;
  return <StudentOverview />;
}
