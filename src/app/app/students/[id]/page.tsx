"use client";
import { use } from "react";
import { RecordPage } from "@/components/views/student";

/** The ID comes straight from the URL on purpose: changing it is the IDOR test (T01). The server decides. */
export default function StudentRecord({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <RecordPage studentId={encodeURIComponent(id)} />;
}
