"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, Check, DatabaseZap, Fingerprint, KeyRound, LockKeyhole, PlugZap, ShieldAlert, ShieldCheck, ShieldOff, Wrench } from "lucide-react";
import { api, useApi, type ApiError } from "@/lib/api";
import { greeting, politeName, timeAgo } from "@/lib/format";
import { fmtCode } from "@/lib/catalog";
import { useLive } from "@/lib/live";
import { play } from "@/lib/sound";
import { useUser } from "@/components/user";
import { Badge, Button, Card, CodeInput, DemoCodeHint, Empty, Notice, Rows, fieldBase, useToast } from "@/components/ui";
import { PageHead } from "@/components/record";
import { Safe } from "@/components/Safe";

interface Ev { seq: number; at: string; actor: string; action: string; outcome: string; target: string | null; details: Record<string, string>; hash: string }
interface Alert { id: string; rule: string; severity: string; actor: string; status: string; event_count: number; distinct_targets: number; first_seen: string; last_seen: string }
interface Acct { subject: string; username: string; display_name: string; roles: string[]; mfa_enabled: boolean }
interface Fault { target: string; mode: string; expires_at: string }
interface Verify { ok: boolean; count: number; brokenAt?: number; simulated?: boolean; ms: number }

/* A numbered step: the console is meant to be walked through in this order during the demo. */
function Step({ n, title, what, tryIt, children, className, icon }: { n: number; title: string; what: string; tryIt?: ReactNode; children: ReactNode; className?: string; icon: ReactNode }) {
  return (
    <Card className={clsx("flex flex-col", className)}>
      <div className="flex items-start gap-3.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-ink text-lime">{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold text-sea">Step {n}</p>
          <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.01em]">{title}</h2>
          <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{what}</p>
        </div>
      </div>
      {tryIt && <p className="mt-3 rounded-xl bg-lime/35 px-3.5 py-2 text-[13px] text-lime-ink"><span className="font-semibold">Try it: </span>{tryIt}</p>}
      <div className="mt-5 flex-1">{children}</div>
    </Card>
  );
}

function useNames() {
  const users = useApi<Acct[]>("/api/users");
  return useMemo(() => {
    const m = new Map<string, string>();
    for (const u of users.data ?? []) m.set(u.subject, u.display_name);
    return { name: (id?: string | null) => (id ? m.get(id.replace("student:", "")) ?? id.replace("student:", "") : "someone"), users };
  }, [users]);
}

/* ------------------------------ Step 1: alerts ------------------------------ */
const ALERT_TEXT: Record<string, string> = {
  REPEATED_AUTHORIZATION_DENIALS: "Someone keeps trying to open things they aren't allowed to",
  RECORD_ENUMERATION: "Someone is looking through several students' records",
  BRUTE_FORCE_THEN_SUCCESS: "Several wrong passwords, then a successful sign-in",
};

function Alerts({ name }: { name: (id?: string | null) => string }) {
  const alerts = useApi<Alert[]>("/api/audit/alerts");
  useLive(["alert.raised"], alerts.reload);
  const toast = useToast();
  const set = async (a: Alert, status: "acknowledged" | "resolved") => {
    try {
      await api(`/api/audit/alerts/${a.id}`, { body: { status, note: status === "resolved" ? "Reviewed in the demo" : "" } });
      toast("moss", status === "resolved" ? "Alert closed" : "Alert marked as seen");
      void alerts.reload();
    } catch (e) {
      toast("seal", (e as ApiError).message);
    }
  };
  const open = (alerts.data ?? []).filter((a) => a.status !== "resolved");
  return (
    <Step
      n={1}
      icon={<ShieldAlert className="size-5" />}
      title="Live alerts"
      what="SRAS watches every refused request. When the same account keeps getting refused, an alert appears here instantly, with a sound."
      tryIt={<>sign in as <span className="font-mono">student.test</span> in another window and open five other students&apos; records (change the ID in the address bar).</>}
    >
      {!alerts.data ? <Rows n={2} /> : open.length === 0 ? (
        <Empty title="No open alerts" icon={<ShieldCheck className="size-7 text-moss" />}>Everything is quiet. Run the &quot;try it&quot; step above and watch this space.</Empty>
      ) : (
        <ul className="space-y-3">
          {open.map((a) => (
            <li key={a.id} className={clsx("slide-in rounded-2xl border-2 p-4", a.severity === "HIGH" ? "border-seal/40 bg-seal-soft/60" : "border-amber/40 bg-amber-soft/60")}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={a.severity === "HIGH" ? "seal" : "amber"} dot>{a.severity === "HIGH" ? "High" : "Medium"}</Badge>
                {a.status === "acknowledged" && <Badge tone="sea">Seen</Badge>}
                <span className="ml-auto text-[12.5px] text-ink-3">{timeAgo(a.last_seen)}</span>
              </div>
              <p className="mt-2 text-[16px] font-semibold leading-snug">{ALERT_TEXT[a.rule] ?? a.rule}</p>
              <p className="mt-1 text-[14px] text-ink-2">
                Account: <span className="font-semibold text-ink">{name(a.actor)}</span> <span className="font-mono text-[12px] text-ink-3">({a.actor})</span>, {a.event_count} attempts
                {a.distinct_targets ? ` on ${a.distinct_targets} different students` : ""}.
              </p>
              {a.rule === "BRUTE_FORCE_THEN_SUCCESS" ? (
                <p className="mt-2 flex items-center gap-1.5 text-[13px] text-amber"><ShieldAlert className="size-4" /> The account got in after the failures. Check with its owner that it was really them.</p>
              ) : (
                <p className="mt-2 flex items-center gap-1.5 text-[13px] text-moss"><Check className="size-4" /> SRAS already blocked every attempt. Nothing was shown to them.</p>
              )}
              <div className="mt-3 flex gap-2">
                {a.status === "open" && <Button size="sm" onClick={() => set(a, "acknowledged")}>Mark as seen</Button>}
                <Button size="sm" tone="primary" onClick={() => set(a, "resolved")}>Close alert</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Step>
  );
}

/* ------------------------------ Step 2: log integrity ------------------------------ */
function LogCheck() {
  const tail = useApi<Ev[]>("/api/audit/events?limit=30");
  const [res, setRes] = useState<Verify | null>(null);
  const [edit, setEdit] = useState<{ blocked: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const blocks = useMemo(() => (tail.data ?? []).slice(0, 24).reverse(), [tail.data]);
  const check = async (simulate: boolean) => {
    setBusy(simulate ? "sim" : "ok"); setEdit(null); setRes(null);
    try {
      const target = simulate && blocks.length > 8 ? blocks[blocks.length - 9].seq : undefined;
      const r = await api<Verify>("/api/audit/verify", { body: simulate ? { simulateTamperSeq: target } : {} });
      setRun((x) => x + 1);
      setRes(r);
      setTimeout(() => play(r.ok ? "success" : "alert"), 700);
    } finally { setBusy(null); }
  };
  const tryEdit = async () => {
    if (!blocks.length) return;
    setBusy("edit"); setRes(null);
    try {
      const r = await api<{ blocked: boolean; message: string }>("/api/audit/integrity", { body: { seq: blocks[Math.floor(blocks.length / 2)].seq } });
      setEdit(r);
      play(r.blocked ? "success" : "alert");
    } finally { setBusy(null); }
  };
  const state = (seq: number) => !res ? "idle" : res.ok || seq < (res.brokenAt ?? 0) ? "ok" : seq === res.brokenAt ? "bad" : "after";
  return (
    <Step
      n={2}
      icon={<Fingerprint className="size-5" />}
      title="Prove the log hasn't been changed"
      what="Every action is written to a log where each entry is sealed to the one before it, like links in a chain. Change or delete one entry and the check fails."
    >
      <div className="flex items-center gap-[3px]" key={run} aria-label="The latest log entries">
        {blocks.map((b, i) => {
          const s = state(b.seq);
          return <span key={b.seq} title={`Entry #${b.seq}`} style={{ transitionDelay: `${i * 30}ms` }} className={clsx("h-12 flex-1 rounded-md transition-colors duration-300", s === "idle" && "bg-ink/[0.08]", s === "ok" && "bg-lime", s === "bad" && "bg-seal", s === "after" && "bg-ink/[0.04]")} />;
        })}
      </div>
      <p className="mt-1.5 text-[11.5px] text-ink-3">The latest {blocks.length} entries, oldest on the left.</p>
      <div className="mt-4 min-h-[64px]">
        {res?.ok && <Notice tone="moss" title="Nothing has been changed">All {res.count} entries check out ({res.ms} ms).</Notice>}
        {res && !res.ok && <Notice tone="seal" title={`Caught it: entry #${res.brokenAt} was changed`}>{res.simulated ? "This was a simulation on a copy. The real log is untouched." : "Someone edited the stored log."}</Notice>}
        {edit && <Notice tone={edit.blocked ? "moss" : "seal"} title={edit.blocked ? "The database refused the edit" : "The edit went through"}>{edit.blocked ? "Log entries can't be changed or deleted, even directly in the database." : edit.message}</Notice>}
        {!res && !edit && <p className="text-[13.5px] text-ink-3">Press a button below. Each one takes a second.</p>}
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <Button tone="primary" loading={busy === "ok"} onClick={() => check(false)}>Check the log</Button>
        <Button loading={busy === "sim"} onClick={() => check(true)}>Pretend it was edited</Button>
        <Button loading={busy === "edit"} onClick={tryEdit}>Try to edit it for real</Button>
      </div>
    </Step>
  );
}

/* ------------------------------ Step 3: break things ------------------------------ */
const PARTS = [
  { target: "idp", icon: PlugZap, title: "Sign-in service", what: "Nobody can sign in, and no error details leak.", test: "open a private window and try to sign in.", modes: [["outage", "Turn it off"], ["timeout", "Make it slow"], ["malformed", "Send garbage"], ["forged", "Send a fake pass"]] },
  { target: "pdp", icon: LockKeyhole, title: "Permission checker", what: "Every record request is refused. Never allowed.", test: "as a student, open My record.", modes: [["outage", "Turn it off"]] },
  { target: "audit", icon: DatabaseZap, title: "Log writer", what: "Grade changes are refused, because they can't be recorded.", test: "as an advisor, request a correction.", modes: [["outage", "Turn it off"]] },
] as const;

function BreakIt() {
  const f = useApi<Fault[]>("/api/ops/faults");
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (f.data?.some((x) => new Date(x.expires_at).getTime() < now)) void f.reload(); }, [now, f]);
  const set = async (target: string, mode: string) => {
    setBusy(`${target}:${mode}`);
    try {
      f.setData(await api<Fault[]>("/api/ops/faults", { body: { target, mode } }));
      play(mode === "off" ? "success" : "alert");
      toast(mode === "off" ? "moss" : "sea", mode === "off" ? "Fixed" : "Broken for 2 minutes. It fixes itself.");
    } catch (e) { toast("seal", (e as ApiError).message); } finally { setBusy(null); }
  };
  return (
    <Step
      n={3}
      icon={<Wrench className="size-5" />}
      title="Break something on purpose"
      what="A secure system has to fail safely. Switch off one part, try to use SRAS, and see that it refuses instead of letting people through. Each switch turns itself back on after 2 minutes."
      
    >
      <div className="grid gap-3 md:grid-cols-3">
        {PARTS.map((p) => {
          const active = f.data?.find((x) => x.target === p.target);
          const left = active ? Math.max(0, Math.round((new Date(active.expires_at).getTime() - now) / 1000)) : 0;
          return (
            <div key={p.target} className={clsx("rounded-2xl border-2 p-4 transition-colors", active ? "border-seal/50 bg-seal-soft/50" : "border-line bg-white")}>
              <div className="flex items-center gap-2.5">
                <p.icon className={clsx("size-5", active ? "text-seal" : "text-ink")} />
                <p className="font-semibold">{p.title}</p>
                <span className={clsx("ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold", active ? "bg-seal text-white" : "bg-moss-soft text-moss")}>
                  {active && <span className="live-dot size-1.5 rounded-full bg-white" />}
                  {active ? `Broken, ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Working"}
                </span>
              </div>
              <p className="mt-2 text-[13.5px] text-ink-2"><span className="font-medium text-ink">When broken:</span> {p.what}</p>
              <p className="mt-1 text-[13px] text-ink-3">Test: {p.test}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {p.modes.map(([m, label]) => (
                  <Button key={m} size="sm" tone={active?.mode === m ? "danger" : "secondary"} loading={busy === `${p.target}:${m}`} onClick={() => set(p.target, m)}>{label}</Button>
                ))}
                {active && <Button size="sm" tone="approve" loading={busy === `${p.target}:off`} onClick={() => set(p.target, "off")}>Fix now</Button>}
              </div>
            </div>
          );
        })}
      </div>
    </Step>
  );
}

/* ------------------------------ Step 4: activity in plain words ------------------------------ */
function describe(e: Ev, name: (id?: string | null) => string): { text: string; tone: "ok" | "bad" | "warn" | "plain" } {
  const who = e.actor === "anonymous" ? "Someone" : name(e.actor);
  const course = e.details.course ? fmtCode(e.details.course) : "";
  switch (e.action) {
    case "auth.success": return { text: `${who} signed in`, tone: "ok" };
    case "auth.logout": return { text: `${who} signed out`, tone: "plain" };
    case "auth.failure": return { text: `Wrong password for ${e.details.username}`, tone: "warn" };
    case "auth.mfa_failure": return { text: `${who} typed a wrong code`, tone: "warn" };
    case "auth.locked": case "auth.throttled": return { text: "Sign-in blocked after too many tries", tone: "bad" };
    case "auth.idp_unavailable": return { text: "Sign-in service broken: nobody was let in", tone: "bad" };
    case "auth.stepup": return { text: `${who} confirmed a sensitive action with a code`, tone: "ok" };
    case "auth.password_ok": return { text: `${who} entered the right password`, tone: "plain" };
    case "auth.mfa_enrolled": return { text: `${who} set up two-step sign-in`, tone: "ok" };
    case "authz.denied": return { text: e.target?.startsWith("student:") ? `${who} was blocked from ${name(e.target)}'s record` : `${who} was blocked from a staff-only page`, tone: "bad" };
    case "authz.unavailable": return { text: `${who} was refused because the permission checker is down`, tone: "bad" };
    case "record.read": return { text: e.target === `student:${e.actor}` ? `${who} opened their own record` : `${who} opened ${name(e.target)}'s record`, tone: "plain" };
    case "correction.submitted": return { text: `${who} asked to change ${name(e.target)}'s ${course} from ${e.details.from} to ${e.details.to}`, tone: "plain" };
    case "correction.approved": return { text: `${who} approved ${name(e.target)}'s ${course}: now ${e.details.to}`, tone: "ok" };
    case "correction.rejected": return { text: `${who} rejected the ${course} change for ${name(e.target)}`, tone: "warn" };
    case "correction.stale_refused": return { text: `An out-of-date ${course} change was refused`, tone: "warn" };
    case "assignment.granted": return { text: `${who} assigned an advisor to ${name(e.target)}`, tone: "plain" };
    case "assignment.revoked": return { text: `${who} removed ${name(e.target)}'s advisor`, tone: "warn" };
    case "ops.fault_injection": return { text: `${who} ${e.details.mode === "off" ? "fixed" : "broke"} the ${e.target === "idp" ? "sign-in service" : e.target === "pdp" ? "permission checker" : "log writer"}`, tone: e.details.mode === "off" ? "ok" : "bad" };
    case "audit.verified": return { text: `${who} checked the log`, tone: "ok" };
    case "mfa.reset": return { text: `${who} reset ${name(e.target)}'s sign-in app`, tone: "warn" };
    case "note.created": return { text: `${who} added an advising note`, tone: "plain" };
    case "advising.request_created": return { text: `${who} asked their advisor a question`, tone: "plain" };
    case "advising.responded": return { text: `${who} answered a student's question`, tone: "plain" };
    default: return { text: `${who}: ${e.action.replace(/[._]/g, " ")}`, tone: "plain" };
  }
}

function Activity({ name }: { name: (id?: string | null) => string }) {
  const ev = useApi<Ev[]>("/api/audit/events?limit=14");
  useEffect(() => { const t = setInterval(() => void ev.reload(), 5000); return () => clearInterval(t); }, [ev]);
  return (
    <Step n={4} icon={<ShieldCheck className="size-5" />} title="What just happened" what="Every action anyone takes, in plain words, newest first. Updates every few seconds.">
      {!ev.data ? <Rows n={6} /> : (
        <ul className="divide-y divide-line">
          {ev.data.map((e) => {
            const d = describe(e, name);
            return (
              <li key={e.seq} className="flex items-center gap-3 py-2.5">
                <span className={clsx("size-2.5 shrink-0 rounded-full", d.tone === "ok" && "bg-moss", d.tone === "bad" && "bg-seal", d.tone === "warn" && "bg-amber", d.tone === "plain" && "bg-ink/25")} />
                <span className="min-w-0 flex-1 text-[14px]">{d.text}</span>
                <span className="shrink-0 text-[12px] text-ink-3">{timeAgo(e.at)}</span>
              </li>
            );
          })}
        </ul>
      )}
      <Link href="/app/audit" className="mt-4 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-sea hover:underline">Open the full activity log <ArrowRight className="size-3.5" /></Link>
    </Step>
  );
}

/* ------------------------------ Reset someone's sign-in app ------------------------------ */
function ResetApp({ users, reload }: { users: Acct[] | null; reload: () => void }) {
  const me = useUser();
  const [who, setWho] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  const list = (users ?? []).filter((u) => u.mfa_enabled && u.subject !== me.id);
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      await api(`/api/users/${who}/mfa-reset`, { body: { code } });
      toast("moss", "Done. They will scan a new QR code at their next sign-in.");
      setWho(""); setCode(""); reload();
    } catch (e) { setErr((e as ApiError).message); setCode(""); } finally { setBusy(false); }
  };
  return (
    <Card className="h-full">
      <div className="flex items-start gap-3.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-ink/[0.06] text-ink"><KeyRound className="size-5" /></span>
        <div>
          <h2 className="text-[18px] font-semibold leading-tight">Someone lost their phone?</h2>
          <p className="mt-1 text-[14px] text-ink-2">Reset their sign-in app so they can set it up again. Needs your own code to confirm.</p>
        </div>
      </div>
      <div className="mt-4 space-y-3">
        <select aria-label="Account" className={`${fieldBase} h-11 w-full text-[14px]`} value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Choose an account</option>
          {list.map((u) => <option key={u.subject} value={u.subject}>{u.display_name} ({u.username})</option>)}
        </select>
        {who && <><CodeInput value={code} onChange={setCode} /><DemoCodeHint /></>}
        {err && <Notice tone="seal">{err}</Notice>}
        <Button tone="danger" className="w-full" disabled={!who || code.length !== 6} loading={busy} onClick={go}><ShieldOff className="size-4" /> Reset sign-in app</Button>
      </div>
    </Card>
  );
}

export function SecurityConsole() {
  const user = useUser();
  const { name, users } = useNames();
  return (
    <>
      <PageHead
        title={`${greeting()}, ${politeName(user.name, user.honorific)}`}
        sub="This is the security console. Walk through the four steps to show how SRAS spots attacks, protects its records and fails safely."
      />
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7"><Safe label="alerts"><Alerts name={name} /></Safe></div>
        <div className="lg:col-span-5"><Safe label="log"><LogCheck /></Safe></div>
        <div className="lg:col-span-12"><Safe label="break"><BreakIt /></Safe></div>
        <div className="lg:col-span-7"><Safe label="activity"><Activity name={name} /></Safe></div>
        <div className="lg:col-span-5"><Safe label="reset"><ResetApp users={users.data} reload={users.reload} /></Safe></div>
      </div>
      <p className="mt-4 text-center text-[12.5px] text-white/55">
        For the written report: <Link href="/app/hunt" className="underline">threat hunt results</Link> and <Link href="/app/lab" className="underline">detailed failure tests</Link>.
      </p>
    </>
  );
}
