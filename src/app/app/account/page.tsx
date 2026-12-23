"use client";
import { ShieldCheck, LogOut } from "lucide-react";
import { api, useApi } from "@/lib/api";
import { clearDrafts } from "@/lib/drafts";
import { dateTime, ROLE_LABEL, timeAgo } from "@/lib/format";
import { Avatar, Badge, Button, Card, CardHead, Mono, Rows } from "@/components/ui";
import { PageHead } from "@/components/record";

interface Me { id: string; name: string; honorific: string | null; roles: string[]; expiresAt: number; amr: string[]; username: string; email: string; mfaEnrolledAt: string | null; recentSignIns: { seq: number; at: string; action: string; outcome: string; ip: string | null }[] }

const LABEL: Record<string, string> = {
  "auth.success": "Signed in", "auth.logout": "Signed out", "auth.failure": "Wrong password", "auth.mfa_failure": "Wrong code",
  "auth.password_ok": "Password accepted", "auth.mfa_enrolled": "Two-step sign-in set up", "auth.stepup": "Confirmed a privileged action",
  "auth.stepup_failure": "Confirmation code rejected",
};

export default function Account() {
  const me = useApi<Me>("/api/me");
  const d = me.data;
  return (
    <>
      <PageHead title="Account and security" sub="What SRAS knows about your sign-in." actions={<Button onClick={async () => { clearDrafts(); await api("/api/auth/logout", { method: "POST" }).catch(() => undefined); window.location.href = "/login"; }}><LogOut className="size-4" /> Sign out</Button>} />
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          {!d ? <Rows n={4} /> : (
            <>
              <div className="flex items-center gap-4">
                <Avatar id={d.id} name={d.name} size={72} />
                <div><p className="text-[18px] font-semibold leading-tight">{d.honorific ? `${d.honorific} ${d.name}` : d.name}</p><p className="text-[13px] text-ink-3">{d.email}</p><div className="mt-2 flex flex-wrap gap-1.5">{d.roles.map((r) => <Badge key={r} tone="ink">{ROLE_LABEL[r]}</Badge>)}</div></div>
              </div>
              <dl className="mt-6 space-y-3 text-[14px]">
                <div className="flex justify-between gap-4"><dt className="text-ink-3">Username</dt><dd className="font-mono text-[13px]">{d.username}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-ink-3">Subject ID</dt><dd className="font-mono text-[13px]">{d.id}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-ink-3">Two-step sign-in</dt><dd className="flex items-center gap-1.5 text-moss"><ShieldCheck className="size-4" />On since {d.mfaEnrolledAt ? dateTime(d.mfaEnrolledAt) : "today"}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-ink-3">This session</dt><dd>{d.amr.includes("rec") ? "Recovery code" : d.amr.includes("demo") ? "Password and demo code 000000" : "Password and authenticator"}, ends {dateTime(new Date(d.expiresAt * 1000))}</dd></div>
              </dl>
            </>
          )}
        </Card>
        <Card className="lg:col-span-7">
          <CardHead title="Recent sign-in activity" hint="From the audit log. If something here wasn't you, tell the security officer." />
          {!d ? <Rows n={5} /> : (
            <ul className="divide-y divide-line">
              {d.recentSignIns.map((e) => (
                <li key={e.seq} className="flex items-center gap-3 py-2.5 text-[14px]">
                  <span className={`size-2 rounded-full ${e.outcome === "success" ? "bg-moss" : "bg-seal"}`} />
                  <span className="flex-1">{LABEL[e.action] ?? e.action}</span>
                  <Mono>{e.ip ?? ""}</Mono>
                  <span className="w-24 text-right text-[12.5px] text-ink-3">{timeAgo(e.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
