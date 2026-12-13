"use client";
import { useUser } from "@/components/user";
import { RecordPage } from "@/components/views/student";

export default function MyRecord() {
  return <RecordPage studentId={useUser().id} />;
}
