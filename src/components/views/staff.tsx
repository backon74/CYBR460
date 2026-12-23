"use client";
import { useState } from "react";
import Link from "next/link";
import { fmtCode } from "@/lib/catalog";
import clsx from "clsx";
import { ArrowRight, ChevronRight, Reply, ShieldCheck, Users } from "lucide-react";
import { api, useApi, type ApiError } from "@/lib/api";
import { greeting, politeName, timeAgo, dateTime } from "@/lib/format";
import { useUser, has } from "@/components/user";
import { Avatar, Badge, Button, Card, CardHead, CodeInput, DemoCodeHint, Dialog, fieldBase, Empty, Field, GradeChip, Mono, Notice, Rows, Segmented, StatusBadge, inputCls, useToast } from "@/components/ui";
import { CorrectionSteps, PageHead } from "@/components/record";
import { useLive } from "@/lib/live";
import { Safe } from "@/components/Safe";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";
import { play } from "@/lib/sound";
import type { AdvisingRow } from "./student";

interface Advisee { id: string; name: string; program: string; year_level: number; gpa: number | null; credits: number; open_requests: number }
export interface Correction {
  id: string; student_id: string; student_name: string; course_code: string; course_title: string; term: string;
  current_grade: string; proposed_grade: string; justification: string; requested_by: string; requested_by_name: string;
  status: string; decided_by_name: string | null; decided_at: string | null; decision_reason: string | null; created_at: string;
}

/* ================================ Advisor ================================ */
export function AdvisorOverview() {
  const user = useUser();
  const advisees = useApi<Advisee[]>("/api/advisees");
  const adv = useApi<AdvisingRow[]>("/api/advising");
  const mine = useApi<Correction[]>("/api/corrections/mine");
  useLive(["correction.approved", "correction.rejected", "correction.closed"], mine.reload);
  useLive(["advising.new"], adv.reload);
  useLive(["assignment.changed"], advisees.reload);
  const waiting = adv.data?.filter((a) => a.status === "open") ?? [];
  const pending = mine.data?.filter((c) => c.status === "pending").length ?? 0;

  return (
    <>
      <PageHead
        title={`${greeting()}, ${politeName(user.name, user.honorific)}`}
        sub={advisees.data ? `${advisees.data.length} advisees. ${waiting.length === 0 ? "No questions waiting." : `${waiting.length} ${waiting.length === 1 ? "question is" : "questions are"} waiting for you.`}` : "Loading…"}
        actions={has(user, "registrar") ? <Badge tone="amber">You also hold the registrar role</Badge> : undefined}
      />
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHead title="Your advisees" hint="Only students currently assigned to you appear here. Access is checked again on every request." />
          {!advisees.data ? <Rows n={6} /> : advisees.data.length === 0 ? <Empty title="No assigned students" icon={<Users className="size-6" />}>The registrar manages advisor assignments.</Empty> : (
            <ul className="-mx-2">
              {advisees.data.map((s) => (
                <li key={s.id}>
                  <Link href={`/app/students/${s.id}`} className="lift group flex items-center gap-3.5 rounded-2xl px-2 py-2.5 hover:bg-white">
                    <Avatar id={s.id} name={s.name} size={40} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{s.name}</p>
                      <p className="truncate text-[12.5px] text-ink-3"><span className="font-mono">{s.id}</span>, {s.program}</p>
                    </div>
                    {s.open_requests > 0 && <Badge tone="amber">{s.open_requests} waiting</Badge>}
                    <div className="hidden w-20 text-right sm:block">
                      <p className="font-display text-[24px] leading-none tnum">{s.gpa?.toFixed(2) ?? "—"}</p>
                      <p className="text-[11.5px] text-ink-3">GPA</p>
                    </div>
                    <ChevronRight className="size-4 text-ink-3 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-3 sm:space-y-4 lg:col-span-4">
          <Card>
            <CardHead title="Waiting for you" action={<Link href="/app/advising" className="text-[13px] font-medium text-sea hover:underline">Inbox</Link>} />
            {!adv.data ? <Rows n={2} /> : waiting.length === 0 ? <p className="text-[13.5px] text-ink-3">You&apos;re all caught up.</p> : (
              <ul className="space-y-3">
                {waiting.slice(0, 4).map((a) => (
                  <li key={a.id} className="rounded-2xl bg-amber-soft/60 p-3.5">
                    <p className="text-[13px] font-medium">{a.student_name}</p>
                    <p className="mt-0.5 text-[14px] leading-snug">{a.topic}</p>
                    <p className="mt-1 text-[12px] text-ink-3">{timeAgo(a.created_at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHead title="Your corrections" hint={pending ? `${pending} waiting for a registrar` : undefined} action={<Link href="/app/corrections" className="text-[13px] font-medium text-sea hover:underline">All</Link>} />
            {!mine.data ? <Rows n={2} /> : mine.data.length === 0 ? <p className="text-[13.5px] text-ink-3">Open a student&apos;s record and choose Correct on a course.</p> : (
              <ul className="space-y-2.5">
                {mine.data.slice(0, 4).map((c) => (
                  <li key={c.id} className="flex items-center gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium">{c.student_name} <span className="font-normal text-ink-3"><span className="font-mono">{fmtCode(c.course_code)}</span> {c.current_grade} to {c.proposed_grade}</span></p>
                      <div className="mt-1.5"><CorrectionSteps status={c.status} compact /></div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

export function AdvisorInbox() {
  const user = useUser();
  const adv = useApi<AdvisingRow[]>("/api/advising");
  useLive(["advising.new"], adv.reload);
  const [replying, setReplying] = useState<AdvisingRow | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  // A draft belongs to one question only. It is discarded on close and restored only for the same
  // user and question (for example after a session timeout).
  const draftId = (a: AdvisingRow) => `advising:${a.id}:reply`;
  const open = (a: AdvisingRow) => { setText((loadDraft<{ text: string }>(user.id, draftId(a))?.text ?? "").slice(0, 1000)); setReplying(a); setErr(null); };
  const close = () => { if (replying) clearDraft(user.id, draftId(replying)); setReplying(null); setText(""); setErr(null); };
  const edit = (t: string) => { setText(t); if (replying) saveDraft(user.id, draftId(replying), { text: t }); };
  const send = async () => {
    if (!replying) return;
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/advising/${replying.id}/respond`, { body: { response: text } });
      clearDraft(user.id, draftId(replying));
      toast("moss", `Reply sent to ${replying.student_name}`);
      setReplying(null);
      setText("");
      void adv.reload();
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHead title="Advising inbox" sub="Questions from your assigned students." />
      <div className="mx-auto max-w-3xl space-y-3">
        {!adv.data ? <Rows n={3} /> : adv.data.length === 0 ? <Card><Empty title="No questions yet" /></Card> : adv.data.map((a) => (
          <Card key={a.id}>
            <div className="flex items-start gap-3">
              <Avatar id={a.student_id} name={a.student_name ?? ""} size={38} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{a.student_name}</p><span className="text-[12.5px] text-ink-3">{timeAgo(a.created_at)}</span><span className="ml-auto"><StatusBadge status={a.status} /></span></div>
                <p className="mt-1 font-medium">{a.topic}</p>
                <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{a.message}</p>
                {a.response ? (
                  <div className="mt-3 rounded-2xl bg-ink/[0.035] p-3.5 text-[14px]"><p className="text-[12.5px] text-ink-3">Your reply, {timeAgo(a.responded_at)}</p><p className="mt-1">{a.response}</p></div>
                ) : (
                  <Button size="sm" className="mt-3" onClick={() => open(a)}><Reply className="size-3.5" /> Reply</Button>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
      <Dialog open={!!replying} onClose={close} title={`Reply to ${replying?.student_name?.split(" ")[0] ?? ""}`}>
        <div className="space-y-4">
          <p className="rounded-2xl bg-ink/[0.035] p-3.5 text-[14px] text-ink-2">{replying?.message}</p>
          <textarea rows={5} className={`${inputCls} h-auto py-3`} value={text} onChange={(e) => edit(e.target.value.slice(0, 1000))} aria-label="Reply" />
          {err && <Notice tone="seal">{err}</Notice>}
          <div className="flex justify-end gap-2"><Button tone="ghost" onClick={close}>Cancel</Button><Button tone="primary" loading={busy} disabled={text.trim().length < 3} onClick={send}>Send reply</Button></div>
        </div>
      </Dialog>
    </>
  );
}

function CorrectionCard({ c, actions }: { c: Correction; actions?: React.ReactNode }) {
  return (
    <Card as="article" className={clsx("lift !p-5", c.status === "pending" && "ring-2 ring-amber/35")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <CorrectionSteps status={c.status} />
        <StatusBadge status={c.status} />
      </div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex items-center gap-2.5 sm:w-[190px]">
          <div className="flex items-center gap-2.5"><GradeChip grade={c.current_grade} size="lg" /><ArrowRight className="size-5 text-ink-3" /><GradeChip grade={c.proposed_grade} size="lg" /></div>
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{c.student_name} <span className="font-normal text-ink-3">({c.student_id})</span></p>
          <p className="text-[13.5px] text-ink-2"><Mono>{fmtCode(c.course_code)}</Mono> {c.course_title}, {c.term}</p>
          <blockquote className="mt-3 border-l-2 border-ink/15 pl-3 text-[14px] leading-relaxed text-ink-2">{c.justification}</blockquote>
          <p className="mt-3 text-[12.5px] text-ink-3">
            Proposed by {c.requested_by_name} {timeAgo(c.created_at)}
            {c.decided_by_name && <>. Decided by {c.decided_by_name}, {dateTime(c.decided_at!)}</>}
          </p>
          {c.decision_reason && <p className="mt-1 text-[12.5px] text-ink-2">Reason: {c.decision_reason}</p>}
        </div>
        {actions && <div className="flex gap-2 sm:flex-col">{actions}</div>}
      </div>
    </Card>
  );
}

export function MyCorrections() {
  const mine = useApi<Correction[]>("/api/corrections/mine");
  useLive(["correction.approved", "correction.rejected", "correction.closed"], mine.reload);
  return (
    <div className="space-y-3">
      {!mine.data ? <Rows n={3} /> : mine.data.length === 0 ? <Card><Empty title="You haven't proposed any corrections">Open a student&apos;s record from Overview and choose Correct on a graded course.</Empty></Card> : mine.data.map((c) => <CorrectionCard key={c.id} c={c} />)}
    </div>
  );
}

/* ================================ Registrar ================================ */
function DecisionDialog({ c, mode, onClose, onDone }: { c: Correction | null; mode: "approve" | "reject"; onClose: () => void; onDone: () => void }) {
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [done, setDone] = useState<Correction | null>(null);
  const [doneMode, setDoneMode] = useState<"approve" | "reject">("approve");
  const toast = useToast();
  const close = () => { setCode(""); setReason(""); setErr(null); setDone(null); onClose(); };
  const submit = async () => {
    if (!c) return;
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/corrections/${c.id}/decision`, { body: { decision: mode, code, ...(reason.trim() ? { reason: reason.trim() } : {}) } });
      toast("moss", mode === "approve" ? `Approved: ${fmtCode(c.course_code)} is now ${c.proposed_grade} for ${c.student_name}` : "Correction rejected; the grade is unchanged");
      play(mode === "approve" ? "success" : "soft");
      setDone(c);
      setDoneMode(mode);
      setCode(""); setReason("");
      onDone();
    } catch (e) {
      setErr(e as ApiError);
      setCode("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!c || !!done} onClose={close} title={done ? (doneMode === "approve" ? "Grade updated" : "Correction rejected") : mode === "approve" ? "Approve this correction" : "Reject this correction"}>
      {done && (
        <div className="space-y-6 text-center">
          <svg viewBox="0 0 64 64" className="pop mx-auto size-20" aria-hidden>
            <circle cx="32" cy="32" r="30" fill={doneMode === "approve" ? "#FFB38A" : "#fbe5e1"} />
            {doneMode === "approve" ? <path d="M19 33l9 9 17-19" fill="none" stroke="#5A2410" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" className="draw-check" /> : <path d="M23 23l18 18M41 23L23 41" fill="none" stroke="#b93a30" strokeWidth="5" strokeLinecap="round" className="draw-check" />}
          </svg>
          <div>
            <p className="text-[16px] font-medium">{done.student_name}, {done.course_title}</p>
            <div className="mt-3 flex items-center justify-center gap-3">
              <GradeChip grade={done.current_grade} size="lg" /><ArrowRight className="size-5 text-ink-3" />
              <span className={clsx(doneMode === "reject" && "opacity-40 line-through")}><GradeChip grade={done.proposed_grade} size="lg" /></span>
            </div>
          </div>
          <div className="flex justify-center rounded-2xl bg-ink/[0.035] p-4"><CorrectionSteps status={doneMode === "approve" ? "approved" : "rejected"} /></div>
          <p className="text-[13.5px] text-ink-2">{doneMode === "approve" ? "The transcript and GPA are updated. The student and the advisor have just been notified." : "The grade stays as it was. The advisor has been notified with your reason."}</p>
          <Button tone="primary" size="lg" className="w-full" onClick={close}>Done</Button>
        </div>
      )}
      {c && !done && (
        <div className="space-y-5">
          <div className="flex items-center gap-3 rounded-2xl bg-ink/[0.035] p-4">
            <div className="min-w-0 flex-1"><p className="font-medium">{c.student_name}</p><p className="text-[13px] text-ink-3"><span className="font-mono">{fmtCode(c.course_code)}</span>, {c.term}. Proposed by {c.requested_by_name}.</p></div>
            <GradeChip grade={c.current_grade} size="lg" /><ArrowRight className="size-4 text-ink-3" /><GradeChip grade={c.proposed_grade} size="lg" />
          </div>
          <Field label={mode === "approve" ? "Note for the record (optional)" : "Reason for the advisor"} htmlFor="r">
            <textarea id="r" rows={2} className={`${inputCls} h-auto py-2.5`} value={reason} onChange={(e) => setReason(e.target.value.slice(0, 400))} />
          </Field>
          <Field label="Confirm with your authenticator code" hint="Grade decisions need a fresh second factor, even inside your session." htmlFor="sc">
            <CodeInput id="sc" value={code} onChange={setCode} />
          </Field>
          <DemoCodeHint />
          {err && <Notice tone={err.status === 409 || err.status === 503 ? "amber" : "seal"} title={err.code === "separation_of_duties" ? "Separation of duties" : undefined}>{err.message}</Notice>}
          <div className="flex justify-end gap-2">
            <Button tone="ghost" onClick={close}>Cancel</Button>
            <Button tone={mode === "approve" ? "approve" : "danger"} loading={busy} disabled={code.length !== 6 || (mode === "reject" && reason.trim().length < 5)} onClick={submit}>
              <ShieldCheck className="size-4" /> {mode === "approve" ? `Approve ${c.proposed_grade}` : "Reject"}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function RegistrarQueue({ heading = true }: { heading?: boolean }) {
  const user = useUser();
  const [tab, setTab] = useState<"queue" | "decided">("queue");
  const list = useApi<Correction[]>(`/api/corrections/queue?scope=${tab}`);
  useLive(["correction.new"], list.reload);
  const [pick, setPick] = useState<{ c: Correction; mode: "approve" | "reject" } | null>(null);
  return (
    <>
      {heading && (
        <PageHead
          title={`${greeting()}, ${politeName(user.name, user.honorific)}`}
          sub={tab === "queue" && list.data ? (list.data.length ? `${list.data.length} grade ${list.data.length === 1 ? "correction needs" : "corrections need"} a decision.` : "No corrections are waiting.") : "Grade corrections proposed by advisors."}
          actions={<Segmented value={tab} onChange={setTab} options={[{ value: "queue", label: "Waiting" }, { value: "decided", label: "Decided" }]} />}
        />
      )}
      {!heading && <div className="mb-3 flex justify-end"><Segmented value={tab} onChange={setTab} options={[{ value: "queue", label: "Waiting" }, { value: "decided", label: "Decided" }]} /></div>}
      <div className="space-y-3">
        {!list.data ? <Rows n={3} /> : list.data.length === 0 ? <Card><Empty title={tab === "queue" ? "Nothing to decide" : "No decisions yet"}>{tab === "queue" ? "New requests from advisors appear here." : undefined}</Empty></Card> : list.data.map((c) => (
          <Safe key={c.id} label="correction"><CorrectionCard
            key={c.id}
            c={c}
            actions={tab === "queue" && c.status === "pending" ? (
              <>
                <Button tone="approve" size="lg" className="hover:scale-105" onClick={() => setPick({ c, mode: "approve" })}>Approve</Button>
                <Button tone="secondary" size="lg" onClick={() => setPick({ c, mode: "reject" })}>Reject</Button>
              </>
            ) : undefined}
          /></Safe>
        ))}
      </div>
      <DecisionDialog c={pick?.c ?? null} mode={pick?.mode ?? "approve"} onClose={() => setPick(null)} onDone={() => { setPick(null); void list.reload(); }} />
    </>
  );
}

export function CorrectionsPage() {
  const user = useUser();
  const both = has(user, "advisor") && has(user, "registrar");
  const [view, setView] = useState<"mine" | "queue">(has(user, "advisor") ? "mine" : "queue");
  if (!has(user, "advisor")) return <RegistrarQueue />;
  return (
    <>
      <PageHead
        title="Grade corrections"
        sub={view === "mine" ? "Requests you proposed. Only a registrar can decide them." : "Requests from all advisors."}
        actions={both ? <Segmented value={view} onChange={setView} options={[{ value: "mine", label: "My requests" }, { value: "queue", label: "Registrar queue" }]} /> : undefined}
      />
      {both && view === "queue" && <div className="mb-3"><Notice tone="amber">You hold both roles. You can decide other advisors&apos; requests, but the server refuses any decision on a request you proposed yourself.</Notice></div>}
      {view === "mine" ? <MyCorrections /> : <RegistrarQueue heading={false} />}
    </>
  );
}

interface AssignData { assignments: { advisor_id: string; advisor_name: string; student_id: string; student_name: string; active: boolean; assigned_at: string; revoked_at: string | null }[]; advisors: { id: string; name: string }[]; students: { id: string; name: string }[] }

export function Assignments() {
  const a = useApi<AssignData>("/api/assignments");
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const set = async (advisorId: string, studentId: string, active: boolean) => {
    setBusy(studentId);
    try {
      await api("/api/assignments", { body: { advisorId, studentId, active } });
      toast("moss", active ? "Advisor assigned" : "Assignment revoked; access ends immediately");
      await a.reload();
    } catch (e) {
      toast("seal", (e as ApiError).message);
    } finally {
      setBusy(null);
    }
  };
  const current = (sid: string) => a.data?.assignments.find((x) => x.student_id === sid && x.active);
  return (
    <>
      <PageHead title="Advisor assignments" sub="An advisor can open a student's record only while assigned. Revoking takes effect on the next request." />
      <Card>
        {!a.data ? <Rows n={8} /> : (
          <ul className="divide-y divide-line">
            {a.data.students.map((s) => {
              const cur = current(s.id);
              return (
                <li key={s.id} className={clsx("flex flex-wrap items-center gap-3 py-3", busy === s.id && "opacity-60")}>
                  <Avatar id={s.id} name={s.name} size={34} />
                  <div className="min-w-[160px] flex-1"><p className="font-medium">{s.name}</p><Mono>{s.id}</Mono></div>
                  <select
                    aria-label={`Advisor for ${s.name}`}
                    className={`${fieldBase} h-9 min-w-[220px] text-[14px]`}
                    value={cur?.advisor_id ?? ""}
                    onChange={(e) => e.target.value && set(e.target.value, s.id, true)}
                    disabled={busy === s.id}
                  >
                    <option value="">No advisor</option>
                    {a.data!.advisors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                  <Button size="sm" tone="ghost" disabled={!cur || busy === s.id} onClick={() => cur && set(cur.advisor_id, s.id, false)}>Revoke</Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
