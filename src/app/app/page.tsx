"use client";
import { useUser, has } from "@/components/user";
import { StudentOverview } from "@/components/views/student";
import { AdvisorOverview, RegistrarQueue } from "@/components/views/staff";
import { AuditorOverview } from "@/components/views/auditor";

export default function Overview() {
  const u = useUser();
  if (has(u, "auditor")) return <AuditorOverview />;
  if (has(u, "advisor")) return <AdvisorOverview />;
  if (has(u, "registrar")) return <RegistrarQueue />;
  return <StudentOverview />;
}
