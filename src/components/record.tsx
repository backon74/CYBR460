"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { fmtCode } from "@/lib/catalog";
import clsx from "clsx";
import { Lock, Mail, Phone, PencilLine, ArrowRight, MessageSquarePlus, Check, Hourglass, X as XIcon } from "lucide-react";
import { play } from "@/lib/sound";
import { api, type ApiError } from "@/lib/api";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";
import { useUser } from "./user";
import { dateTime, timeAgo } from "@/lib/format";
import { Avatar, Badge, Button, Card, CardHead, Dialog, Empty, Field, GradeChip, Mono, Notice, inputCls, useToast } from "./ui";

export interface Enrollment { id: string; course_code: string; title: string; credits: number; term: string; term_order: number; grade: string | null }
export interface RecordData {
  profile: { id: string; name: string; email: string; program: string; year_level: number; entry_term: string };
  contact: { phone: string | null; personalEmail: string | null } | null;
  advisor: { id: string; name: string; honorific: string | null; email: string } | null;
  enrollments: Enrollment[];
  pending: { enrollment_id: string; current_grade: string; proposed_grade: string; status: string; created_at: string }[];
  history: { correction_id: string; old_grade: string; new_grade: string; applied_at: string; course_code: string; term: string; requested_by_name: string; approved_by_name: string }[];
  summary: { gpa: number | null; credits: number; inProgress: number };
}

export const GRADES = ["A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "F"];

export function PageHead({ title, sub, actions, serif = true }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; serif?: boolean }) {
  return (
    <div className="page-head rise flex flex-wrap items-end justify-between gap-4 px-2 pb-5 pt-2 sm:px-3">
      <div className="min-w-0">
        <h1 className={clsx(serif ? "font-display text-[38px] leading-[1.05] sm:text-[46px]" : "text-[28px] font-semibold tracking-[-0.02em]")}>{title}</h1>
        {sub && <p className="mt-1.5 text-[14.5px] text-ink-2">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function GpaDial({ gpa, credits }: { gpa: number | null; credits: number }) {
  const pct = gpa ? gpa / 4 : 0;
  const r = 52;
  const c = 2 * Math.PI * r;
  const arc = c * 0.75;
  return (
    <div className="relative grid size-[150px] place-items-center">
      <svg viewBox="0 0 128 128" className="absolute inset-0 -rotate-[225deg]" aria-hidden>
        <circle cx="64" cy="64" r={r} fill="none" stroke="rgb(19 41 75 / 0.07)" strokeWidth="10" strokeDasharray={`${arc} ${c}`} strokeLinecap="round" />
        <circle cx="64" cy="64" r={r} fill="none" stroke="#13294B" strokeWidth="10" strokeDasharray={`${arc * pct} ${c}`} strokeLinecap="round" className="transition-[stroke-dasharray] duration-700" />
      </svg>
      <div className="text-center">
        <p className="font-display text-[42px] leading-none tnum">{gpa?.toFixed(2) ?? "—"}</p>
        <p className="mt-1 text-[12px] text-ink-3">GPA, {credits} credits</p>
      </div>
    </div>
  );
}

export function standing(gpa: number | null) {
  if (gpa === null) return { label: "No grades yet", tone: "neutral" as const };
  if (gpa >= 3.5) return { label: "Dean's list", tone: "moss" as const };
  if (gpa >= 2) return { label: "Good standing", tone: "sea" as const };
  return { label: "Academic probation", tone: "seal" as const };
}

export function AccessDenied({ error }: { error: ApiError }) {
  return (
    <Card className="mx-auto my-6 max-w-xl text-center">
      <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-seal-soft text-seal">
        <Lock className="size-6" />
      </div>
      <h2 className="font-display text-[32px] leading-tight">You don&apos;t have access to this record</h2>
      <p className="mx-auto mt-2 max-w-md text-[14px] text-ink-2">
        Records are visible only to the student, their currently assigned advisor and the registrar. This request was refused by the server
        and recorded in the audit log.
      </p>
      {error.requestId && <p className="mt-4"><Mono>Reference {error.requestId.slice(0, 8)}</Mono></p>}
    </Card>
  );
}

/** Three-step tracker used wherever a correction appears: Submitted, Registrar review, Grade updated. */
export function CorrectionSteps({ status, compact }: { status: string; compact?: boolean }) {
  const stopped = status === "rejected" || status === "failed";
  const steps = [
    { label: "Submitted", state: "done" },
    { label: stopped ? (status === "rejected" ? "Rejected" : "Closed") : "Registrar review", state: status === "approved" ? "done" : stopped ? "stopped" : "active" },
    { label: "Grade updated", state: status === "approved" ? "done" : "todo" },
  ];
  return (
    <ol className={clsx("flex items-center", compact ? "gap-1.5" : "gap-2")}>
      {steps.map((s, i) => (
        <li key={i} className="flex items-center gap-1.5">
          {i > 0 && <span className={clsx("h-0.5 rounded-full", compact ? "w-4" : "w-8", s.state === "todo" ? "bg-ink/10" : s.state === "stopped" ? "bg-seal/50" : "bg-moss/60")} />}
          <span
            className={clsx(
              "grid shrink-0 place-items-center rounded-full",
              compact ? "size-5" : "size-7",
              s.state === "done" && "bg-moss text-white",
              s.state === "active" && "pending-pulse bg-amber text-white",
              s.state === "stopped" && "bg-seal text-white",
              s.state === "todo" && "border-2 border-dashed border-ink/20 text-ink-3",
            )}
          >
            {s.state === "done" ? <Check className={compact ? "size-3" : "size-4"} /> : s.state === "active" ? <Hourglass className={compact ? "size-3" : "size-3.5"} /> : s.state === "stopped" ? <XIcon className={compact ? "size-3" : "size-4"} /> : null}
          </span>
          <span className={clsx("whitespace-nowrap font-medium", compact ? "text-[11.5px]" : "text-[13px]", s.state === "active" ? "text-amber" : s.state === "stopped" ? "text-seal" : s.state === "done" ? "text-moss" : "text-ink-3")}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

export function Transcript({ enrollments, onCorrect, pending = [] }: { enrollments: Enrollment[]; onCorrect?: (e: Enrollment) => void; pending?: RecordData["pending"] }) {
  const terms = useMemo(() => {
    const m = new Map<string, Enrollment[]>();
    for (const e of enrollments) m.set(e.term, [...(m.get(e.term) ?? []), e]);
    return [...m.entries()];
  }, [enrollments]);
  return (
    <div className="space-y-6">
      {terms.map(([term, rows]) => {
        const current = rows.every((r) => !r.grade);
        return (
          <div key={term}>
            <div className="mb-2 flex items-center gap-2 px-1">
              <h3 className="text-[14px] font-semibold">{term}</h3>
              {current && <Badge tone="sea" dot>Current term</Badge>}
              <span className="ml-auto text-[12.5px] text-ink-3 tnum">{rows.reduce((s, r) => s + r.credits, 0)} credits</span>
            </div>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
              {rows.map((r) => (
                <li key={r.id} className={clsx("group flex flex-wrap items-center gap-3 px-4 py-3 transition-colors", pending.some((p) => p.enrollment_id === r.id) ? "bg-amber-soft/50" : "hover:bg-ink/[0.02]")}>
                  <Mono className="w-[68px] shrink-0">{fmtCode(r.course_code)}</Mono>
                  <span className="min-w-0 flex-1 truncate text-[14px]">{r.title}</span>
                  <span className="hidden w-10 text-right text-[12.5px] text-ink-3 tnum sm:block">{r.credits} cr</span>
                  {(() => {
                    const p = pending.find((x) => x.enrollment_id === r.id);
                    if (p)
                      return (
                        <span className="pending-pulse inline-flex items-center gap-1.5 rounded-full bg-amber px-3 py-1 text-[12px] font-semibold text-white">
                          <Hourglass className="size-3.5" /> Awaiting registrar: {p.current_grade} to {p.proposed_grade}
                        </span>
                      );
                    if (onCorrect && r.grade)
                      return (
                        <button
                          onClick={() => onCorrect(r)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-sea/25 bg-sea-soft px-3 py-1.5 text-[12.5px] font-semibold text-sea transition-all hover:scale-105 hover:bg-sea hover:text-white"
                        >
                          <PencilLine className="size-3.5" /> Request correction
                        </button>
                      );
                    return null;
                  })()}
                  <GradeChip grade={r.grade} />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function GradeHistory({ history }: { history: RecordData["history"] }) {
  return (
    <Card>
      <CardHead title="Grade changes" hint="Approved corrections. This history can't be edited." />
      {history.length === 0 ? (
        <p className="text-[13.5px] text-ink-3">No grade on this record has been changed.</p>
      ) : (
        <ul className="space-y-3">
          {history.map((h) => (
            <li key={h.correction_id} className="rounded-2xl bg-ink/[0.03] p-3.5">
              <div className="flex items-center gap-2.5">
                <Mono>{fmtCode(h.course_code)}</Mono>
                <span className="text-[12.5px] text-ink-3">{h.term}</span>
                <span className="ml-auto flex items-center gap-1.5">
                  <GradeChip grade={h.old_grade} />
                  <ArrowRight className="size-3.5 text-ink-3" />
                  <GradeChip grade={h.new_grade} />
                </span>
              </div>
              <p className="mt-2 text-[12.5px] text-ink-3">
                Proposed by {h.requested_by_name}, approved by {h.approved_by_name}, {dateTime(h.applied_at)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ProfileCard({ data, children, stacked }: { data: RecordData; children?: ReactNode; stacked?: boolean }) {
  const st = standing(data.summary.gpa);
  return (
    <Card className={clsx("flex flex-col gap-5", !stacked && "sm:flex-row sm:items-center")}>
      <GpaDial gpa={data.summary.gpa} credits={data.summary.credits} />
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={st.tone} dot>{st.label}</Badge>
          <Badge>{data.profile.program}</Badge>
          <Badge>Year {data.profile.year_level}</Badge>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13.5px]">
          <div><dt className="text-ink-3">Student ID</dt><dd className="font-mono text-[13px]">{data.profile.id}</dd></div>
          <div><dt className="text-ink-3">Started</dt><dd>{data.profile.entry_term}</dd></div>
          <div className="col-span-2 sm:col-span-1"><dt className="text-ink-3">University email</dt><dd className="truncate">{data.profile.email}</dd></div>
          <div><dt className="text-ink-3">In progress</dt><dd className="tnum">{data.summary.inProgress} courses</dd></div>
        </dl>
        {data.contact ? (
          <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-3 text-[13px] text-ink-2">
            <span className="flex items-center gap-1.5"><Phone className="size-3.5 text-ink-3" />{data.contact.phone}</span>
            <span className="flex items-center gap-1.5"><Mail className="size-3.5 text-ink-3" />{data.contact.personalEmail}</span>
            <span className="text-[12px] text-ink-3">Encrypted at rest; shown to you and your advisor only.</span>
          </div>
        ) : (
          <p className="border-t border-line pt-3 text-[12.5px] text-ink-3">Personal contact details are hidden for your role (least privilege).</p>
        )}
        {children}
      </div>
    </Card>
  );
}

export function AdvisorCard({ advisor, onAsk }: { advisor: RecordData["advisor"]; onAsk?: () => void }) {
  if (!advisor) return null;
  return (
    <Card>
      <p className="text-[13px] text-ink-3">Your advisor</p>
      <div className="mt-3 flex items-center gap-3.5">
        <Avatar id={advisor.id} name={advisor.name} size={58} />
        <div className="min-w-0">
          <p className="font-semibold leading-tight">{advisor.honorific} {advisor.name}</p>
          <p className="truncate text-[13px] text-ink-3">{advisor.email}</p>
        </div>
      </div>
      {onAsk && (
        <Button tone="primary" className="mt-4 w-full" onClick={onAsk}>
          <MessageSquarePlus className="size-4" /> Ask a question
        </Button>
      )}
    </Card>
  );
}

export function CorrectionDialog({ target, studentName, onClose, onDone }: { target: Enrollment | null; studentName: string; onClose: () => void; onDone: () => void }) {
  const [grade, setGrade] = useState<string>("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [done, setDone] = useState<{ from: string; to: string; course: string } | null>(null);
  const toast = useToast();
  const user = useUser();
  // Unsent work is kept per advisor and per enrollment, so it can never show under another student.
  const draftId = target ? `correction:${target.id}` : null;
  useEffect(() => {
    if (!target || !draftId) return;
    const d = loadDraft<{ grade: string; why: string }>(user.id, draftId);
    if (!d) return;
    if (d.grade && GRADES.includes(d.grade) && d.grade !== target.grade) setGrade(d.grade);
    if (d.why) setWhy(d.why.slice(0, 600));
  }, [draftId, user.id]);
  const edit = (g: string, w: string) => { setGrade(g); setWhy(w); if (draftId) saveDraft(user.id, draftId, { grade: g, why: w }); };
  const reset = () => { if (draftId) clearDraft(user.id, draftId); setGrade(""); setWhy(""); setErr(null); setDone(null); };
  const submit = async () => {
    if (!target) return;
    setBusy(true);
    setErr(null);
    try {
      await api("/api/corrections", { body: { enrollmentId: target.id, expectedCurrentGrade: target.grade, proposedGrade: grade, justification: why } });
      clearDraft(user.id, `correction:${target.id}`);
      setDone({ from: target.grade!, to: grade, course: target.title });
      play("success");
      toast("moss", "Correction sent to the registrar");
      onDone();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!target || !!done} onClose={() => { reset(); onClose(); }} title={done ? "Sent to the registrar" : "Request a grade correction"}>
      {done && (
        <div className="space-y-6 text-center">
          <svg viewBox="0 0 64 64" className="pop mx-auto size-20" aria-hidden>
            <circle cx="32" cy="32" r="30" fill="#FFB38A" />
            <path d="M19 33l9 9 17-19" fill="none" stroke="#5A2410" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" className="draw-check" />
          </svg>
          <div>
            <p className="text-[16px] font-medium">{done.course}</p>
            <div className="mt-3 flex items-center justify-center gap-3"><GradeChip grade={done.from} size="lg" /><ArrowRight className="size-5 text-ink-3" /><GradeChip grade={done.to} size="lg" /></div>
          </div>
          <div className="flex justify-center rounded-2xl bg-ink/[0.035] p-4"><CorrectionSteps status="pending" /></div>
          <p className="text-[13.5px] text-ink-2">The grade won&apos;t change until a registrar approves it. You and the student will be notified the moment it&apos;s decided.</p>
          <Button tone="primary" size="lg" className="w-full" onClick={() => { reset(); onClose(); }}>Done</Button>
        </div>
      )}
      {target && !done && (
        <div className="space-y-5">
          <div className="flex items-center gap-3 rounded-2xl bg-ink/[0.035] p-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{target.title}</p>
              <p className="text-[13px] text-ink-3">{studentName}, <span className="font-mono">{fmtCode(target.course_code)}</span>, {target.term}</p>
            </div>
            <GradeChip grade={target.grade} size="lg" />
            <ArrowRight className="size-4 text-ink-3" />
            {grade ? <GradeChip grade={grade} size="lg" /> : <span className="grid h-11 min-w-14 place-items-center rounded-lg border border-dashed border-ink/20 text-ink-3">?</span>}
          </div>
          <Field label="Proposed grade">
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-11">
              {GRADES.map((g) => (
                <button
                  key={g}
                  type="button"
                  disabled={g === target.grade}
                  onClick={() => edit(g, why)}
                  className={clsx(
                    "h-10 rounded-xl border text-[14px] font-semibold tnum transition-colors disabled:opacity-30",
                    grade === g ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink/30",
                  )}
                >
                  {g}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Justification" hint={`${why.trim().length}/600. Explain the evidence; the registrar sees this.`} htmlFor="why">
            <textarea id="why" value={why} onChange={(e) => edit(grade, e.target.value.slice(0, 600))} rows={4} className={`${inputCls} h-auto py-3 leading-relaxed`} placeholder="For example: the lab 4 mark was graded but not added to the final total." />
          </Field>
          {err && <Notice tone="seal">{err.message}{err.fields?.length ? ` (${err.fields.join(", ")})` : ""}</Notice>}
          <Notice>Advisors can&apos;t change grades directly. A registrar must approve this request, and you can&apos;t approve your own.</Notice>
          <div className="flex justify-end gap-2">
            <Button tone="ghost" onClick={() => { reset(); onClose(); }}>Cancel</Button>
            <Button tone="primary" size="lg" loading={busy} disabled={!grade || why.trim().length < 20} onClick={submit}>Send to registrar</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function NotesPanel({ studentId }: { studentId: string }) {
  const [notes, setNotes] = useState<{ id: string; body: string; created_at: string; author: string }[] | null>(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api<typeof notes>(`/api/students/${studentId}/notes`).then(setNotes, () => setNotes([]));
  useEffect(() => {
    void load();
  }, [studentId]);
  const add = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/students/${studentId}/notes`, { body: { body } });
      setBody("");
      await load();
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHead title="Advising notes" hint="Visible to advising staff only." />
      <div className="space-y-2">
        <textarea value={body} onChange={(e) => setBody(e.target.value.slice(0, 1000))} rows={2} className={`${inputCls} h-auto py-2.5`} placeholder="Add a note about this conversation" />
        {err && <p className="text-[12.5px] text-seal">{err}</p>}
        <div className="flex justify-end"><Button size="sm" tone="primary" loading={busy} disabled={body.trim().length < 3} onClick={add}>Add note</Button></div>
      </div>
      <ul className="mt-4 space-y-3">
        {notes === null ? <li className="skeleton h-14" /> : notes.length === 0 ? <Empty title="No notes yet" /> : notes.map((n) => (
          <li key={n.id} className="rounded-2xl bg-ink/[0.03] p-3.5">
            <p className="text-[14px] leading-relaxed">{n.body}</p>
            <p className="mt-1.5 text-[12px] text-ink-3">{n.author}, {timeAgo(n.created_at)}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
