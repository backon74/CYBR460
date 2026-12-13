"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { ChevronDown, Fingerprint, PlugZap, RefreshCw, ScanSearch, ShieldOff, Timer, DatabaseZap, ServerCrash } from "lucide-react";
import { api, useApi, type ApiError } from "@/lib/api";
import { dateTime, greeting, politeName, timeAgo, ROLE_LABEL } from "@/lib/format";
import { useUser } from "@/components/user";
import { Avatar, Badge, Button, Card, CardHead, CodeInput, DemoCodeHint, Dialog, fieldBase, Empty, Field, Mono, Notice, Rows, Segmented, StatusBadge, useToast } from "@/components/ui";
import { PageHead } from "@/components/record";

interface Ev { seq: number; at: string; request_id: string; actor: string; actor_role: string | null; action: string; outcome: string; target: string | null; details: Record<string, unknown>; ip: string | null; prev_hash: string; hash: string }
interface Alert { id: string; rule: string; severity: string; actor: string; status: string; event_count: number; distinct_targets: number; first_seen: string; last_seen: string; summary: string; suggested_action: string; escalations: string; note: string | null }
interface Verify { ok: boolean; count: number; headHash: string; brokenAt?: number; reason?: string; simulated?: boolean; ms: number }

const RULE_TITLE: Record<string, string> = {
  REPEATED_AUTHORIZATION_DENIALS: "Repeated access denials",
  RECORD_ENUMERATION: "Several students' records probed",
  BRUTE_FORCE_THEN_SUCCESS: "Failed sign-ins, then a success",
};

const outcomeTone = (o: string) => (o === "success" ? "moss" : o === "denied" ? "seal" : o === "failure" ? "amber" : o === "error" ? "amber" : "neutral") as "moss" | "seal" | "amber" | "neutral";

/* ------------------------------ The chain verifier ------------------------------ */
function ChainVerifier() {
  const tail = useApi<Ev[]>("/api/audit/events?limit=30");
  const [result, setResult] = useState<Verify | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ blocked: boolean; message: string } | null>(null);
  const [run, setRun] = useState(0);
  const blocks = useMemo(() => (tail.data ?? []).slice(0, 26).reverse(), [tail.data]);

  const verify = async (simulate?: boolean) => {
    setBusy(simulate ? "sim" : "verify");
    setEdit(null);
    setResult(null);
    const target = simulate && blocks.length > 8 ? blocks[blocks.length - 9].seq : undefined;
    try {
      const r = await api<Verify>("/api/audit/verify", { body: simulate ? { simulateTamperSeq: target } : {} });
      setRun((x) => x + 1);
      setResult(r);
    } finally {
      setBusy(null);
    }
  };
  const tryEdit = async () => {
    if (!blocks.length) return;
    setBusy("edit");
    setResult(null);
    try {
      setEdit(await api("/api/audit/integrity", { body: { seq: blocks[Math.floor(blocks.length / 2)].seq } }));
    } finally {
      setBusy(null);
    }
  };

  const state = (seq: number) => {
    if (!result) return "idle";
    if (result.ok) return "ok";
    if (seq < (result.brokenAt ?? 0)) return "ok";
    if (seq === result.brokenAt) return "broken";
    return "unverified";
  };

  return (
    <Card className="overflow-hidden">
      <CardHead
        title="Audit chain"
        hint="Each event stores an HMAC of the one before it. Change or remove any row and every later link stops matching."
      />
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="font-display text-[52px] leading-none tnum">{result?.count ?? "…"}</p>
          <p className="mt-1 text-[12.5px] text-ink-3">events in the log</p>
        </div>
        <div className="min-w-0 text-right">
          <p className="text-[12px] text-ink-3">Chain head</p>
          <Mono className="block truncate">{(result?.headHash ?? tail.data?.[0]?.hash ?? "").slice(0, 20)}…</Mono>
        </div>
      </div>

      <div className="mt-5 flex items-center gap-[3px]" aria-label="Most recent events in the chain" key={run}>
        {blocks.map((b, i) => {
          const s = state(b.seq);
          return (
            <div key={b.seq} className="flex flex-1 items-center gap-[3px]">
              <span
                title={`#${b.seq} ${b.action}`}
                style={{ transitionDelay: `${i * 28}ms` }}
                className={clsx(
                  "h-9 flex-1 rounded-[6px] transition-colors duration-300",
                  s === "idle" && "bg-ink/[0.07]",
                  s === "ok" && "bg-lime",
                  s === "broken" && "bg-seal",
                  s === "unverified" && "bg-ink/[0.04] [background-image:repeating-linear-gradient(135deg,transparent_0_4px,rgb(20_33_43/0.08)_4px_5px)]",
                )}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[10.5px] text-ink-3"><span>#{blocks[0]?.seq ?? ""}</span><span>newest #{blocks[blocks.length - 1]?.seq ?? ""}</span></div>

      <div className="mt-4 min-h-[52px]">
        {result?.ok && <Notice tone="moss">All {result.count} events verified in {result.ms} ms. No event has been edited, removed or reordered.</Notice>}
        {result && !result.ok && (
          <Notice tone="seal" title={result.simulated ? `Simulated edit detected at event #${result.brokenAt}` : `Chain broken at event #${result.brokenAt}`}>
            {result.reason}.{result.simulated && " The simulation changed an in-memory copy only; the stored log is untouched."}
          </Notice>
        )}
        {edit && (
          <Notice tone={edit.blocked ? "moss" : "seal"} title={edit.blocked ? "The database refused the edit" : "Edit was accepted"}>
            <span className="font-mono text-[12px]">{edit.message}</span>
          </Notice>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button tone="primary" loading={busy === "verify"} onClick={() => verify(false)}><Fingerprint className="size-4" /> Verify chain</Button>
        <Button loading={busy === "sim"} onClick={() => verify(true)}>Simulate an edited event</Button>
        <Button tone="ghost" loading={busy === "edit"} onClick={tryEdit}>Try to edit the stored log</Button>
      </div>
    </Card>
  );
}

function ActivityBars() {
  const s = useApi<{ events: string; denials24h: string; authfail24h: string; open_alerts: string; hourly: { h: string; denied: string; ok: string }[] }>("/api/audit/stats");
  const max = Math.max(1, ...(s.data?.hourly ?? []).map((h) => Number(h.denied) + Number(h.ok)));
  return (
    <Card>
      <CardHead title="Last 24 hours" />
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-seal-soft/70 p-3.5"><p className="font-display text-[34px] leading-none text-seal tnum">{s.data?.denials24h ?? "…"}</p><p className="mt-1 text-[12.5px] text-seal/90">access denials</p></div>
        <div className="rounded-2xl bg-amber-soft/70 p-3.5"><p className="font-display text-[34px] leading-none text-amber tnum">{s.data?.authfail24h ?? "…"}</p><p className="mt-1 text-[12.5px] text-amber/90">failed sign-ins</p></div>
      </div>
      <div className="mt-4 flex h-20 items-end gap-1" aria-label="Events per hour">
        {(s.data?.hourly ?? []).map((h, i) => (
          <div key={i} className="flex flex-1 flex-col justify-end gap-px" title={`${h.h}:00, ${h.ok} allowed, ${h.denied} refused`}>
            <span style={{ height: `${(Number(h.denied) / max) * 72}px` }} className="rounded-t-[3px] bg-seal/80" />
            <span style={{ height: `${Math.max(2, (Number(h.ok) / max) * 72)}px` }} className="rounded-b-[3px] bg-ink/20" />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-4 text-[12px] text-ink-3"><span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-ink/25" />allowed</span><span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-seal/80" />refused or failed</span></div>
    </Card>
  );
}

function AlertsPanel() {
  const alerts = useApi<Alert[]>("/api/audit/alerts");
  const toast = useToast();
  useEffect(() => {
    const t = setInterval(() => void alerts.reload(), 15000);
    return () => clearInterval(t);
  }, [alerts]);
  const update = async (a: Alert, status: "acknowledged" | "resolved") => {
    try {
      await api(`/api/audit/alerts/${a.id}`, { body: { status, note: status === "resolved" ? "Reviewed during demo" : "" } });
      toast("moss", status === "resolved" ? `${a.id} resolved` : `${a.id} acknowledged`);
      void alerts.reload();
    } catch (e) {
      toast("seal", (e as ApiError).message);
    }
  };
  return (
    <Card>
      <CardHead title="Alerts" hint="Raised automatically from the audit stream. Nothing is locked automatically; a person decides." />
      {!alerts.data ? <Rows n={3} /> : alerts.data.length === 0 ? <Empty title="No alerts" icon={<ShieldOff className="size-6" />}>Five access denials within ten minutes, or probing three different students&apos; records, raises one here.</Empty> : (
        <ul className="space-y-3">
          {alerts.data.map((a) => (
            <li key={a.id} className={clsx("rounded-2xl border p-4", a.status === "resolved" ? "border-line bg-white/60 opacity-70" : a.severity === "HIGH" ? "border-seal/20 bg-seal-soft/40" : "border-amber/20 bg-amber-soft/40")}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={a.severity === "HIGH" ? "seal" : "amber"}>{a.severity === "HIGH" ? "High" : "Medium"}</Badge>
                <p className="font-semibold">{RULE_TITLE[a.rule] ?? a.rule}</p>
                <span className="ml-auto"><StatusBadge status={a.status} /></span>
              </div>
              <p className="mt-2 text-[14px]">{a.summary}. Actor <Mono className="text-ink">{a.actor}</Mono>.</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{a.suggested_action}</p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
                <span>{a.id}</span>
                <span>First seen {timeAgo(a.first_seen)}</span>
                <span>{a.event_count} events{a.distinct_targets ? `, ${a.distinct_targets} students` : ""}</span>
                {Number(a.escalations) > 0 && <span>Escalation record sent to the data protection officer</span>}
              </div>
              {a.status !== "resolved" && (
                <div className="mt-3 flex gap-2">
                  {a.status === "open" && <Button size="sm" onClick={() => update(a, "acknowledged")}>Acknowledge</Button>}
                  <Button size="sm" tone="ghost" onClick={() => update(a, "resolved")}>Mark resolved</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function AuditorOverview() {
  const user = useUser();
  const s = useApi<{ open_alerts: string }>("/api/audit/stats");
  const n = Number(s.data?.open_alerts ?? 0);
  return (
    <>
      <PageHead title={`${greeting()}, ${politeName(user.name, user.honorific)}`} sub={s.data ? (n ? `${n} open ${n === 1 ? "alert needs" : "alerts need"} review.` : "No open alerts.") : "Security and data protection overview."} />
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-12">
        <div className="space-y-3 sm:space-y-4 lg:col-span-7"><AlertsPanel /></div>
        <div className="space-y-3 sm:space-y-4 lg:col-span-5"><ChainVerifier /><ActivityBars /></div>
      </div>
    </>
  );
}

/* ------------------------------ Audit log ------------------------------ */
export function AuditLog() {
  const [action, setAction] = useState("");
  const [outcome, setOutcome] = useState("");
  const [actor, setActor] = useState("");
  const qs = new URLSearchParams({ ...(action && { action }), ...(outcome && { outcome }), ...(actor.trim() && { actor: actor.trim() }) }).toString();
  const ev = useApi<Ev[]>(`/api/audit/events${qs ? `?${qs}` : ""}`);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      <PageHead title="Full activity log" sub="Every action, who did it and whether it was allowed. Entries can never be edited or deleted. Click a row for its details." actions={<Button onClick={() => void ev.reload()}><RefreshCw className="size-4" /> Refresh</Button>} />
      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          <select aria-label="Action" className={`${fieldBase} h-9 text-[14px]`} value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All actions</option>
            <option value="auth.">Sign-in</option>
            <option value="authz.">Access decisions</option>
            <option value="record.">Record reads</option>
            <option value="correction.">Corrections</option>
            <option value="assignment.">Assignments</option>
            <option value="ops.">Fault injection</option>
            <option value="mfa.">MFA administration</option>
          </select>
          <select aria-label="Outcome" className={`${fieldBase} h-9 text-[14px]`} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="">Any outcome</option><option value="success">Success</option><option value="denied">Denied</option><option value="failure">Failure</option><option value="error">Error</option>
          </select>
          <input aria-label="Actor ID" className={`${fieldBase} h-9 w-40 font-mono text-[13px]`} placeholder="Actor, e.g. S24009999" value={actor} onChange={(e) => setActor(e.target.value.slice(0, 12))} />
        </div>
        {!ev.data ? <Rows n={8} /> : ev.data.length === 0 ? <Empty title="No matching events" /> : (
          <ul className="divide-y divide-line">
            {ev.data.map((e) => (
              <li key={e.seq}>
                <button onClick={() => setOpen(open === e.seq ? null : e.seq)} className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-ink/[0.02]" aria-expanded={open === e.seq}>
                  <Mono className="w-12 shrink-0 text-ink-3">#{e.seq}</Mono>
                  <span className="w-[108px] shrink-0 text-[12.5px] text-ink-3 tnum">{dateTime(e.at)}</span>
                  <Mono className="w-[70px] shrink-0 text-ink">{e.actor}</Mono>
                  <span className="min-w-0 flex-1 truncate text-[13.5px]">{e.action}{e.target ? <span className="text-ink-3"> on {e.target}</span> : null}</span>
                  <Badge tone={outcomeTone(e.outcome)}>{e.outcome}</Badge>
                  <ChevronDown className={clsx("size-4 text-ink-3 transition-transform", open === e.seq && "rotate-180")} />
                </button>
                {open === e.seq && (
                  <div className="mb-3 grid gap-3 rounded-2xl bg-ink/[0.035] p-4 text-[12.5px] sm:grid-cols-2">
                    <div><p className="text-ink-3">Details (passwords and codes are never stored)</p><pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[12px]">{JSON.stringify(e.details, null, 2)}</pre></div>
                    <div className="space-y-1.5">
                      <p><span className="text-ink-3">Request</span> <Mono>{e.request_id}</Mono></p>
                      <p><span className="text-ink-3">Roles</span> {e.actor_role ?? "none"}</p>
                      <p><span className="text-ink-3">Source</span> <Mono>{e.ip ?? "n/a"}</Mono></p>
                      <p className="break-all"><span className="text-ink-3">Previous hash</span> <Mono>{e.prev_hash}</Mono></p>
                      <p className="break-all"><span className="text-ink-3">Hash</span> <Mono>{e.hash}</Mono></p>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

/* ------------------------------ Threat hunt ------------------------------ */
interface Hunt { h1: { actor: string; denials: number; distinctTargets: number; maxDistinctIn10Min: number; flagged: boolean; sr09Alert: boolean; enumerationAlert: boolean }[]; h2: { username: string; failures: number; succeededAt: string }[]; eventsScanned: number }
const yes = (v: boolean) => <Badge tone={v ? "seal" : "neutral"}>{v ? "Yes" : "No"}</Badge>;

export function ThreatHunt() {
  const h = useApi<Hunt>("/api/audit/hunt");
  return (
    <>
      <PageHead title="Threat hunt" sub={h.data ? `Two hypotheses, run live against ${h.data.eventsScanned} audit events from the last 7 days.` : "Running the hunt…"} actions={<Button onClick={() => void h.reload()}><ScanSearch className="size-4" /> Run again</Button>} />
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
        <Card>
          <CardHead title="H1: a student account is enumerating other students' records" hint="Source: OWASP API Security Top 10 (2023) API1, broken object level authorization; CWE-639. Signal: denied record reads for 3+ different students within 10 minutes." />
          {!h.data ? <Rows /> : h.data.h1.length === 0 ? <Empty title="No denied record reads in the window" /> : (
            <table className="w-full text-[13.5px]">
              <thead><tr className="text-left text-[12px] text-ink-3"><th className="pb-2 font-medium">Actor</th><th className="pb-2 font-medium">Denials</th><th className="pb-2 font-medium">Students</th><th className="pb-2 font-medium">Flagged</th><th className="pb-2 font-medium">Alert</th></tr></thead>
              <tbody className="divide-y divide-line">{h.data.h1.map((r) => (
                <tr key={r.actor}><td className="py-2"><Mono className="text-ink">{r.actor}</Mono></td><td className="tnum">{r.denials}</td><td className="tnum">{r.maxDistinctIn10Min}</td><td>{yes(r.flagged)}</td><td>{r.sr09Alert ? <Badge tone="seal">SR09</Badge> : r.enumerationAlert ? <Badge tone="amber">Enumeration</Badge> : <Badge>None</Badge>}</td></tr>
              ))}</tbody>
            </table>
          )}
          <p className="mt-4 text-[12.5px] leading-relaxed text-ink-3">Progress report 2 found that slow probing (four denials) stayed under the five-denial SR09 threshold (risk R5). The enumeration rule added for the final build closes that gap: three different students in ten minutes raises a medium alert.</p>
        </Card>
        <Card>
          <CardHead title="H2: credential guessing succeeded" hint="Source: MITRE ATT&CK T1110 (Brute Force). Signal: 3+ failed sign-ins for one username followed by a success within 15 minutes." />
          {!h.data ? <Rows /> : h.data.h2.length === 0 ? <Empty title="No matching sign-in pattern" /> : (
            <ul className="space-y-2.5">{h.data.h2.map((r) => (
              <li key={r.username + r.succeededAt} className="flex items-center gap-3 rounded-2xl bg-amber-soft/60 p-3.5"><Mono className="text-ink">{r.username}</Mono><span className="text-[13px] text-ink-2">{r.failures} failures, then signed in {timeAgo(r.succeededAt)}</span></li>
            ))}</ul>
          )}
          <p className="mt-4 text-[12.5px] leading-relaxed text-ink-3">Limits: the data is synthetic and the attacker behaviour is scripted (see the probe account S24009999, probe.test), so this shows the detection logic works, not how often real attackers would trigger it.</p>
        </Card>
      </div>
    </>
  );
}

/* ------------------------------ Resilience lab ------------------------------ */
interface Fault { target: string; mode: string; set_by: string; expires_at: string }
const LAB = [
  { target: "idp", icon: PlugZap, title: "Identity provider", body: "The external sign-in service. Every mode must end the same way: no session, a 503, nothing internal shown.", modes: [["outage", "Outage"], ["timeout", "Timeout"], ["malformed", "Malformed reply"], ["forged", "Forged token"]], test: "Open a private window and try to sign in." },
  { target: "pdp", icon: ServerCrash, title: "Policy decision point", body: "The authorization service. While it is down, every record read must be refused, never allowed.", modes: [["outage", "Outage"]], test: "As a student or advisor, open a record." },
  { target: "audit", icon: DatabaseZap, title: "Audit service", body: "If an event can't be written, privileged actions (corrections, decisions, assignments) must be refused.", modes: [["outage", "Outage"]], test: "As an advisor, submit a correction." },
] as const;

export function ResilienceLab() {
  const f = useApi<Fault[]>("/api/ops/faults");
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const toast = useToast();
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (f.data?.some((x) => new Date(x.expires_at).getTime() < now)) void f.reload();
  }, [now, f]);
  const set = async (target: string, mode: string) => {
    setBusy(`${target}:${mode}`);
    try {
      f.setData(await api<Fault[]>("/api/ops/faults", { body: { target, mode } }));
      toast(mode === "off" ? "moss" : "sea", mode === "off" ? "Fault cleared" : "Fault active for 2 minutes");
    } catch (e) {
      toast("seal", (e as ApiError).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <PageHead title="Resilience lab" sub="Switch a dependency into a failure mode and watch the system fail closed. Every fault switches itself off after two minutes." />
      <Notice tone="amber">These switches affect everyone using this demo, and each change is written to the audit log first.</Notice>
      <div className="mt-3 grid gap-3 sm:gap-4 lg:grid-cols-3">
        {LAB.map((c) => {
          const active = f.data?.find((x) => x.target === c.target);
          const left = active ? Math.max(0, Math.round((new Date(active.expires_at).getTime() - now) / 1000)) : 0;
          return (
            <Card key={c.target} className={clsx(active && "ring-2 ring-amber/40")}>
              <div className="flex items-center gap-3">
                <span className={clsx("grid size-10 place-items-center rounded-xl", active ? "bg-amber-soft text-amber" : "bg-ink/[0.05] text-ink")}><c.icon className="size-5" /></span>
                <div className="flex-1"><p className="font-semibold">{c.title}</p><p className="text-[12.5px] text-ink-3">{active ? <span className="flex items-center gap-1.5 text-amber"><span className="live-dot size-1.5 rounded-full bg-amber" />{active.mode}, {left}s left</span> : "Healthy"}</p></div>
              </div>
              <p className="mt-3 text-[13.5px] leading-relaxed text-ink-2">{c.body}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {c.modes.map(([m, label]) => (
                  <Button key={m} size="sm" tone={active?.mode === m ? "primary" : "secondary"} loading={busy === `${c.target}:${m}`} onClick={() => set(c.target, m)}>{label}</Button>
                ))}
                {active && <Button size="sm" tone="approve" loading={busy === `${c.target}:off`} onClick={() => set(c.target, "off")}>Restore</Button>}
              </div>
              <p className="mt-4 flex items-center gap-1.5 border-t border-line pt-3 text-[12.5px] text-ink-3"><Timer className="size-3.5" />Try it: {c.test}</p>
            </Card>
          );
        })}
      </div>
    </>
  );
}

/* ------------------------------ People and MFA reset ------------------------------ */
interface Acct { subject: string; username: string; display_name: string; roles: string[]; mfa_enabled: boolean; last_login_at: string | null }
export function People() {
  const user = useUser();
  const list = useApi<Acct[]>("/api/users");
  const [pick, setPick] = useState<Acct | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "staff" | "student">("all");
  const toast = useToast();
  const reset = async () => {
    if (!pick) return;
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/users/${pick.subject}/mfa-reset`, { body: { code } });
      toast("moss", `${pick.display_name} will set up two-step sign-in again`);
      setPick(null);
      setCode("");
      void list.reload();
    } catch (e) {
      setErr((e as ApiError).message);
      setCode("");
    } finally {
      setBusy(false);
    }
  };
  const rows = (list.data ?? []).filter((a) => filter === "all" || (filter === "student" ? a.roles.includes("student") : !a.roles.includes("student")));
  return (
    <>
      <PageHead title="People" sub="Accounts in the identity provider and their two-step sign-in status." actions={<Segmented value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "staff", label: "Staff" }, { value: "student", label: "Students" }]} />} />
      <Card>
        {!list.data ? <Rows n={8} /> : list.error ? <Notice tone="seal">{list.error.message}</Notice> : (
          <ul className="divide-y divide-line">
            {rows.map((a) => (
              <li key={a.subject} className="flex flex-wrap items-center gap-3 py-3">
                <Avatar id={a.subject} name={a.display_name} size={36} />
                <div className="min-w-[180px] flex-1"><p className="font-medium">{a.display_name}</p><p className="text-[12.5px] text-ink-3"><span className="font-mono">{a.username}</span>, {a.roles.map((r) => ROLE_LABEL[r]).join(" and ")}</p></div>
                <span className="text-[12.5px] text-ink-3">Last sign-in {timeAgo(a.last_login_at)}</span>
                {a.mfa_enabled ? <Badge tone="moss" dot>Two-step on</Badge> : <Badge tone="amber" dot>Not set up</Badge>}
                <Button size="sm" tone="ghost" disabled={!a.mfa_enabled || a.subject === user.id} onClick={() => { setPick(a); setErr(null); }}>Reset</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Dialog open={!!pick} onClose={() => setPick(null)} title="Reset two-step sign-in">
        <div className="space-y-4">
          <p className="text-[14px] text-ink-2">{pick?.display_name} will have to scan a new QR code at their next sign-in. Use this only after confirming their identity, for example when they have lost their phone.</p>
          <Field label="Confirm with your authenticator code" htmlFor="rc"><CodeInput id="rc" value={code} onChange={setCode} /></Field>
          <DemoCodeHint />
          {err && <Notice tone="seal">{err}</Notice>}
          <div className="flex justify-end gap-2"><Button tone="ghost" onClick={() => setPick(null)}>Cancel</Button><Button tone="danger" loading={busy} disabled={code.length !== 6} onClick={reset}>Reset two-step sign-in</Button></div>
        </div>
      </Dialog>
    </>
  );
}
