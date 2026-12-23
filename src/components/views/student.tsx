"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarClock, Hourglass, MessageSquarePlus, ShieldCheck } from "lucide-react";
import { api, useApi, type ApiError } from "@/lib/api";
import { greeting, firstName, timeAgo, politeName } from "@/lib/format";
import { useUser, has } from "@/components/user";
import { Avatar, Badge, Button, Card, CardHead, Dialog, Empty, Field, Notice, Rows, Skeleton, StatusBadge, inputCls, useToast } from "@/components/ui";
import { AccessDenied, AdvisorCard, CorrectionDialog, GradeHistory, NotesPanel, PageHead, ProfileCard, Transcript, standing, type Enrollment, type RecordData } from "@/components/record";
import { AcademicCalendar, DegreeProgress, ExamList, GraduationPlan, SummaryStrip, TermGpaChart, Timetable, useAcademics } from "@/components/academics";
import { MEETINGS, todayISO } from "@/lib/catalog";
import { useLive } from "@/lib/live";
import { Safe } from "@/components/Safe";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";

export interface AdvisingRow { id: string; topic: string; message: string; status: string; response: string | null; created_at: string; responded_at: string | null; advisor_name?: string; student_name?: string; student_id: string }

export function AskDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [topic, setTopic] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  const user = useUser();
  const draftId = "advising:new";
  useEffect(() => {
    if (!open) return;
    const d = loadDraft<{ topic: string; message: string }>(user.id, draftId);
    if (d) { setTopic((d.topic ?? "").slice(0, 80)); setMessage((d.message ?? "").slice(0, 1000)); }
  }, [open, user.id]);
  const edit = (t: string, m: string) => { setTopic(t); setMessage(m); saveDraft(user.id, draftId, { topic: t, message: m }); };
  const cancel = () => { clearDraft(user.id, draftId); setTopic(""); setMessage(""); setErr(null); onClose(); };
  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api("/api/advising", { body: { topic, message } });
      clearDraft(user.id, draftId);
      toast("moss", "Question sent to your advisor");
      setTopic("");
      setMessage("");
      onDone();
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={cancel} title="Ask your advisor">
      <div className="space-y-4">
        <Field label="Topic" htmlFor="t"><input id="t" className={inputCls} value={topic} onChange={(e) => edit(e.target.value.slice(0, 80), message)} placeholder="Course load next term" /></Field>
        <Field label="Your question" hint="Plain text. Your advisor usually replies within two working days." htmlFor="m">
          <textarea id="m" rows={5} className={`${inputCls} h-auto py-3 leading-relaxed`} value={message} onChange={(e) => edit(topic, e.target.value.slice(0, 1000))} />
        </Field>
        {err && <Notice tone="seal">{err}</Notice>}
        <div className="flex justify-end gap-2">
          <Button tone="ghost" onClick={cancel}>Cancel</Button>
          <Button tone="primary" loading={busy} disabled={topic.trim().length < 3 || message.trim().length < 10} onClick={send}>Send question</Button>
        </div>
      </div>
    </Dialog>
  );
}

function NextExamBanner({ courses }: { courses: Enrollment[] }) {
  const today = todayISO();
  const next = courses
    .filter((c) => MEETINGS[c.course_code] && MEETINGS[c.course_code].exam.slice(0, 10) >= today)
    .sort((a, b) => MEETINGS[a.course_code].exam.localeCompare(MEETINGS[b.course_code].exam))[0];
  if (!next) return null;
  const m = MEETINGS[next.course_code];
  const isToday = m.exam.slice(0, 10) === today;
  return (
    <div className="rise mb-3 flex flex-wrap items-center gap-3 rounded-[22px] bg-ink px-5 py-3.5 text-white sm:mb-4">
      <CalendarClock className="size-5 text-lime" />
      <p className="text-[14px]">
        {isToday ? "Exam today: " : "Next exam: "}
        <span className="font-semibold">{next.title}</span>, {new Date(m.exam).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} at {m.exam.slice(11)} in {m.room}
      </p>
      <span className="ml-auto rounded-full bg-lime px-3 py-1 text-[12.5px] font-medium text-lime-ink">Finals week</span>
    </div>
  );
}

export function StudentOverview() {
  const user = useUser();
  const rec = useApi<RecordData>(`/api/students/${user.id}/record`);
  const adv = useApi<AdvisingRow[]>("/api/advising");
  const me = useApi<{ recentSignIns: { seq: number; at: string; action: string; outcome: string; ip: string | null }[] }>("/api/me");
  const [ask, setAsk] = useState(false);
  const d = rec.data;
  const a = useAcademics(d?.enrollments);
  useLive(["grade.changed"], rec.reload);
  useLive(["advising.reply"], adv.reload);
  const lastOk = me.data?.recentSignIns.filter((e) => e.action === "auth.success")[1];

  return (
    <>
      <PageHead
        title={`${greeting()}, ${firstName(user.name)}`}
        sub={d ? `Fall 2026: ${a.current.length} courses, ${a.inProgress} credits. ${a.remaining} credits to go after this term.` : "Loading your record…"}
        actions={<Button tone="primary" onClick={() => setAsk(true)}><MessageSquarePlus className="size-4" /> Ask your advisor</Button>}
      />
      {rec.error ? <AccessDenied error={rec.error} /> : (
        <>
          {d && <NextExamBanner courses={a.current} />}
          <div className="grid gap-3 lg:grid-cols-12 sm:gap-4">
            <div className="space-y-3 sm:space-y-4 lg:col-span-8">
              {d ? <Safe label="ProfileCard"><ProfileCard data={d} /></Safe> : <Skeleton className="h-[190px] rounded-[22px]" />}
              {d ? <Safe label="Timetable"><Timetable courses={a.current} /></Safe> : <Skeleton className="h-[360px] rounded-[22px]" />}
              <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
                {d ? <Safe label="ExamList"><ExamList courses={a.current} /></Safe> : <Skeleton className="h-[300px] rounded-[22px]" />}
                {d ? <Safe label="DegreeProgress"><DegreeProgress a={a} /></Safe> : <Skeleton className="h-[300px] rounded-[22px]" />}
              </div>
            </div>
            <div className="space-y-3 sm:space-y-4 lg:col-span-4">
              {d ? <Safe label="AdvisorCard"><AdvisorCard advisor={d.advisor} onAsk={() => setAsk(true)} /></Safe> : <Skeleton className="h-[180px] rounded-[22px]" />}
              <Safe label="AcademicCalendar"><AcademicCalendar /></Safe>
              <Card>
                <CardHead title="Your questions" action={<Link href="/app/advising" className="text-[13px] font-medium text-sea hover:underline">All</Link>} />
                {!adv.data ? <Rows n={2} /> : adv.data.length === 0 ? <p className="text-[13.5px] text-ink-3">You haven&apos;t asked anything yet.</p> : (
                  <ul className="space-y-2.5">
                    {adv.data.slice(0, 3).map((q) => (
                      <li key={q.id} className="flex items-start gap-3">
                        <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium">{q.topic}</p><p className="text-[12px] text-ink-3">{timeAgo(q.created_at)}</p></div>
                        <StatusBadge status={q.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card className="!p-4">
                <div className="flex items-start gap-3 text-[13px] text-ink-2">
                  <ShieldCheck className="mt-0.5 size-4.5 shrink-0 text-moss" />
                  <p>Signed in with two-step verification.{lastOk ? ` Previous sign-in ${timeAgo(lastOk.at)}.` : ""} Only you, your advisor and the registrar can open this record.</p>
                </div>
              </Card>
              <Link href="/app/record" className="card flex items-center justify-between rounded-[22px] p-5 text-[14px] font-medium hover:bg-white">
                Full record, GPA history and graduation plan <ArrowUpRight className="size-4" />
              </Link>
            </div>
          </div>
        </>
      )}
      <AskDialog open={ask} onClose={() => setAsk(false)} onDone={() => { setAsk(false); void adv.reload(); }} />
    </>
  );
}

/** Full record view. Used by students for their own record and by staff for /app/students/[id]. */
export function RecordPage({ studentId }: { studentId: string }) {
  const user = useUser();
  const rec = useApi<RecordData>(`/api/students/${studentId}/record`);
  const [target, setTarget] = useState<Enrollment | null>(null);
  const self = user.id === studentId;
  const isAdvisor = has(user, "advisor") && !self;
  const d = rec.data;
  const a = useAcademics(d?.enrollments);
  useLive(["grade.changed", "correction.approved", "correction.rejected", "correction.closed", "correction.new"], rec.reload);

  if (rec.error) return (<><PageHead title="Student record" /><AccessDenied error={rec.error} /></>);
  return (
    <>
      <PageHead
        title={d ? (self ? "My academic record" : d.profile.name) : <Skeleton className="h-11 w-72" />}
        sub={d ? `${d.profile.program}, year ${d.profile.year_level}. Started ${d.profile.entry_term}.` : undefined}
        actions={!self && d ? <Badge tone="ink">{isAdvisor ? "Viewing as assigned advisor" : "Viewing as registrar (verification)"}</Badge> : undefined}
      />
      <div className="space-y-3 sm:space-y-4">
        {d && d.pending.length > 0 && (
          <div className="rise flex flex-wrap items-center gap-3 rounded-[22px] bg-amber-soft px-5 py-3.5 text-amber">
            <span className="pending-pulse grid size-8 place-items-center rounded-full bg-amber text-white"><Hourglass className="size-4" /></span>
            <p className="text-[14px] font-medium">{d.pending.length === 1 ? "A grade correction on this record is" : `${d.pending.length} grade corrections on this record are`} waiting for registrar approval.</p>
          </div>
        )}
        {d ? <Safe label="SummaryStrip"><SummaryStrip a={a} standing={standing(a.cumulative)} /></Safe> : <Skeleton className="h-[150px] rounded-[22px]" />}
        <div className="grid gap-3 sm:gap-4 lg:grid-cols-12">
          <div className="space-y-3 sm:space-y-4 lg:col-span-8">
            {d ? <Safe label="TermGpaChart"><TermGpaChart a={a} /></Safe> : <Skeleton className="h-[320px] rounded-[22px]" />}
            {d ? <Safe label="GraduationPlan"><GraduationPlan a={a} /></Safe> : <Skeleton className="h-[260px] rounded-[22px]" />}
            <Card>
              <CardHead title="Transcript" hint={isAdvisor ? "To fix a grade, choose Request correction on that course. A registrar must approve it." : "Every course, newest term first."} />
              {d ? <Transcript enrollments={d.enrollments} pending={d.pending} onCorrect={isAdvisor ? setTarget : undefined} /> : <Rows n={6} />}
            </Card>
          </div>
          <div className="space-y-3 sm:space-y-4 lg:col-span-4">
            {d && !self && d.advisor && (
              <Card className="!p-4"><div className="flex items-center gap-3"><Avatar id={d.advisor.id} name={d.advisor.name} size={40} /><div><p className="text-[12.5px] text-ink-3">Assigned advisor</p><p className="font-medium">{d.advisor.honorific} {d.advisor.name}</p></div></div></Card>
            )}
            {d && self && <AdvisorCard advisor={d.advisor} />}
            {d ? <Safe label="DegreeProgress"><DegreeProgress a={a} /></Safe> : <Skeleton className="h-[360px] rounded-[22px]" />}
            {d && <Safe label="GradeHistory"><GradeHistory history={d.history} /></Safe>}
            {isAdvisor && <Safe label="NotesPanel"><NotesPanel studentId={studentId} /></Safe>}
          </div>
        </div>
      </div>
      {d && <CorrectionDialog target={target} studentName={d.profile.name} onClose={() => setTarget(null)} onDone={() => { setTarget(null); void rec.reload(); }} />}
    </>
  );
}

export function StudentAdvising() {
  const adv = useApi<AdvisingRow[]>("/api/advising");
  useLive(["advising.reply"], adv.reload);
  const [ask, setAsk] = useState(false);
  return (
    <>
      <PageHead title="Advising" sub="Questions you've sent to your advisor and their replies." actions={<Button tone="primary" onClick={() => setAsk(true)}><MessageSquarePlus className="size-4" /> New question</Button>} />
      <div className="mx-auto max-w-3xl space-y-3">
        {!adv.data ? <Rows n={3} /> : adv.data.length === 0 ? <Card><Empty title="No questions yet">Ask about course load, electives or graduation planning.</Empty></Card> : adv.data.map((a) => (
          <Card key={a.id}>
            <div className="flex items-start justify-between gap-3"><h3 className="font-semibold">{a.topic}</h3><StatusBadge status={a.status} /></div>
            <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{a.message}</p>
            <p className="mt-2 text-[12px] text-ink-3">Sent {timeAgo(a.created_at)} to {a.advisor_name}</p>
            {a.response && (
              <div className="mt-4 rounded-2xl bg-moss-soft/70 p-4">
                <p className="text-[12.5px] font-medium text-moss">Reply, {timeAgo(a.responded_at)}</p>
                <p className="mt-1 text-[14px] leading-relaxed">{a.response}</p>
              </div>
            )}
          </Card>
        ))}
      </div>
      <AskDialog open={ask} onClose={() => setAsk(false)} onDone={() => { setAsk(false); void adv.reload(); }} />
    </>
  );
}

export { politeName };
