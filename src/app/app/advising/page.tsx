"use client";
import { useUser, has } from "@/components/user";
import { StudentAdvising } from "@/components/views/student";
import { AdvisorInbox } from "@/components/views/staff";

export default function Advising() {
  return has(useUser(), "advisor") ? <AdvisorInbox /> : <StudentAdvising />;
}
