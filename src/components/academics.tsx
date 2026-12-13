"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, GraduationCap, MapPin } from "lucide-react";
import {
  AREA_LABEL, CALENDAR, COURSES, CURRENT_TERM, DAYS, DEGREE_CREDITS, MEETINGS, fmtCode, remainingPlan, shortTerm, todayISO,
  type Area, type CalKind,
} from "@/lib/catalog";
import { Badge, Card, CardHead, Mono } from "./ui";
import type { Enrollment } from "./record";

const POINTS: Record<string, number> = { A: 4, "A-": 3.7, "B+": 3.3, B: 3, "B-": 2.7, "C+": 2.3, C: 2, "C-": 1.7, "D+": 1.3, D: 1, F: 0 };
const gpa = (rows: Enrollment[]) => {
  const g = rows.filter((r) => r.grade);
  const cr = g.reduce((s, r) => s + r.credits, 0);
  return cr ? g.reduce((s, r) => s + POINTS[r.grade!] * r.credits, 0) / cr : null;
};

/* Per-course colour, from the same muted family as the avatars. */
const TONES = [
  "bg-sea-soft text-sea border-sea/20",
  "bg-moss-soft text-moss border-moss/20",
  "bg-amber-soft text-amber border-amber/20",
  "bg-[#ece7f3] text-[#56457a] border-[#56457a]/20",
  "bg-[#f4e3de] text-[#94402f] border-[#94402f]/20",
];
const toneFor = (code: string) => TONES[Object.keys(MEETINGS).indexOf(code) % TONES.length] ?? TONES[0];

export function useAcademics(enrollments: Enrollment[] | undefined) {
  return useMemo(() => {
    const rows = enrollments ?? [];
    const terms = [...new Set(rows.map((r) => r.term))].sort((a, b) => rows.find((r) => r.term === a)!.term_order - rows.find((r) => r.term === b)!.term_order);
    const byTerm = terms.map((t, i) => {
      const inTerm = rows.filter((r) => r.term === t);
      const upTo = rows.filter((r) => terms.indexOf(r.term) <= i);
      return { term: t, gpa: gpa(inTerm), cumulative: gpa(upTo), credits: inTerm.reduce((s, r) => s + r.credits, 0), current: t === CURRENT_TERM };
    });
    const earned = rows.filter((r) => r.grade && r.grade !== "F").reduce((s, r) => s + r.credits, 0);
    const inProgress = rows.filter((r) => !r.grade).reduce((s, r) => s + r.credits, 0);
    const plan = remainingPlan(new Set(rows.filter((r) => r.grade && r.grade !== "F").map((r) => r.course_code)), new Set(rows.filter((r) => !r.grade).map((r) => r.course_code)));
    const failed = rows.filter((r) => r.grade === "F");
    const remaining = Math.max(0, DEGREE_CREDITS - earned - inProgress);
    const graduation = plan.length ? plan[plan.length - 1].term : CURRENT_TERM;
    const areas = (Object.keys(AREA_LABEL) as Area[]).map((a) => {
      const all = Object.entries(COURSES).filter(([, c]) => c.area === a);
      const total = all.reduce((s, [, c]) => s + c.credits, 0);
      const done = rows.filter((r) => r.grade && COURSES[r.course_code]?.area === a).reduce((s, r) => s + r.credits, 0);
      const now = rows.filter((r) => !r.grade && COURSES[r.course_code]?.area === a).reduce((s, r) => s + r.credits, 0);
      return { area: a, total, done, now };
    });
    const current = rows.filter((r) => r.term === CURRENT_TERM);
    return { byTerm, earned, inProgress, remaining, plan, graduation, areas, current, failed, cumulative: gpa(rows) };
  }, [enrollments]);
}
export type Academics = ReturnType<typeof useAcademics>;

/* ------------------------------ Summary strip ------------------------------ */
export function SummaryStrip({ a, standing }: { a: Academics; standing: { label: string; tone: "moss" | "sea" | "seal" | "neutral" } }) {
  const items: [string, React.ReactNode, string][] = [
    ["Cumulative GPA", a.cumulative?.toFixed(2) ?? "—", "on a 4.00 scale"],
    ["Credits earned", `${a.earned}`, `of ${DEGREE_CREDITS} required`],
    ["Still to complete", `${a.remaining}`, `credits after ${CURRENT_TERM}`],
    ["Expected graduation", (a.graduation ?? CURRENT_TERM).replace(" 20", " ’"), a.plan.length ? `${a.plan.length} more ${a.plan.length === 1 ? "term" : "terms"}` : "after this term"],
  ];
  return (
    <Card className="!p-0">
      <div className="grid grid-cols-2 divide-line lg:grid-cols-4 lg:divide-x [&>*:nth-child(-n+2)]:border-b [&>*:nth-child(-n+2)]:border-line lg:[&>*:nth-child(-n+2)]:border-b-0">
        {items.map(([label, value, sub]) => (
          <div key={label} className="p-5">
            <p className="text-[12.5px] text-ink-3">{label}</p>
            <p className="mt-1 font-display text-[40px] leading-none tnum">{value}</p>
            <p className="mt-1.5 text-[12.5px] text-ink-3">{sub}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3 text-[12.5px] text-ink-3">
        <Badge tone={standing.tone} dot>{standing.label}</Badge>
        <span>Standing is recalculated whenever a grade is published or corrected.</span>
      </div>
    </Card>
  );
}

/* ------------------------------ GPA by semester ------------------------------ */
export function TermGpaChart({ a }: { a: Academics }) {
  const W = 640, H = 230, padL = 34, padB = 30, padT = 22;
  const n = a.byTerm.length || 1;
  const slot = (W - padL) / n;
  const bw = Math.min(46, slot * 0.5);
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / 4);
  const pts = a.byTerm.filter((t) => t.cumulative !== null && !t.current).map((t) => {
    const i = a.byTerm.indexOf(t);
    return [padL + slot * i + slot / 2, y(t.cumulative!)] as const;
  });
  return (
    <Card>
      <CardHead title="GPA by semester" hint="Bars show each term's GPA; the line is the cumulative GPA after that term." />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Term GPAs: ${a.byTerm.map((t) => `${t.term} ${t.gpa?.toFixed(2) ?? "in progress"}`).join(", ")}`}>
        {[0, 1, 2, 3, 4].map((v) => (
          <g key={v}>
            <line x1={padL} x2={W} y1={y(v)} y2={y(v)} stroke="rgb(20 33 43 / 0.07)" strokeDasharray={v === 0 ? undefined : "3 4"} />
            <text x={padL - 10} y={y(v) + 4} textAnchor="end" className="fill-ink-3 text-[11px] tnum">{v.toFixed(1)}</text>
          </g>
        ))}
        {a.byTerm.map((t, i) => {
          const x = padL + slot * i + (slot - bw) / 2;
          const v = t.gpa ?? 0;
          return (
            <g key={t.term}>
              {t.current ? (
                <rect x={x} y={padT} width={bw} height={H - padT - padB} rx={8} fill="none" stroke="rgb(43 100 135 / 0.35)" strokeDasharray="4 4" />
              ) : (
                <rect x={x} y={y(v)} width={bw} height={y(0) - y(v)} rx={8} fill={v >= 3.5 ? "#14212b" : "#46535f"} opacity={v >= 3.5 ? 1 : 0.55} />
              )}
              <text x={x + bw / 2} y={t.current ? padT + (H - padT - padB) / 2 + 4 : y(0) - 10} textAnchor="middle" className={clsx("text-[11.5px] font-semibold tnum", t.current ? "fill-sea" : "fill-white")}>
                {t.current ? "now" : v.toFixed(2)}
              </text>
              <text x={x + bw / 2} y={H - 10} textAnchor="middle" className="fill-ink-3 text-[11px]">{shortTerm(t.term)}</text>
            </g>
          );
        })}
        {pts.length > 1 && <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="#b9d94a" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
        {pts.map(([px, py], i) => <circle key={i} cx={px} cy={py} r={4} fill="#d5f06b" stroke="#2a3606" strokeWidth={1.5} />)}
      </svg>
      <div className="mt-2 flex flex-wrap gap-4 text-[12px] text-ink-3">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-ink" />Term GPA 3.50 or higher</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-ink-2/55" />Below 3.50</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-lime-deep" />Cumulative</span>
      </div>
    </Card>
  );
}

/* ------------------------------ Degree progress ------------------------------ */
export function DegreeProgress({ a, compact }: { a: Academics; compact?: boolean }) {
  const pct = (v: number) => `${(v / DEGREE_CREDITS) * 100}%`;
  return (
    <Card>
      <CardHead title="Degree progress" hint={`${a.earned + a.inProgress} of ${DEGREE_CREDITS} credits completed or in progress`} />
      <div className="flex h-3.5 overflow-hidden rounded-full bg-ink/[0.07]" aria-hidden>
        <span style={{ width: pct(a.earned) }} className="bg-ink" />
        <span style={{ width: pct(a.inProgress) }} className="bg-lime" />
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-ink" />{a.earned} earned</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-lime-deep" />{a.inProgress} this term</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-ink/15" />{a.remaining} to go</span>
      </div>
      {!compact && (
        <ul className="mt-5 space-y-3.5">
          {a.areas.map((x) => (
            <li key={x.area}>
              <div className="flex justify-between text-[13px]"><span>{AREA_LABEL[x.area]}</span><span className="text-ink-3 tnum">{x.done}/{x.total}</span></div>
              <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-ink/[0.07]">
                <span style={{ width: `${(x.done / x.total) * 100}%` }} className="bg-ink" />
                <span style={{ width: `${(x.now / x.total) * 100}%` }} className="bg-lime-deep" />
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-5 flex items-center gap-3 rounded-2xl bg-ink/[0.035] p-3.5">
        <GraduationCap className="size-5 text-ink" />
        <p className="text-[13.5px]">Expected to graduate in <span className="font-semibold">{a.graduation}</span></p>
      </div>
    </Card>
  );
}

/* ------------------------------ Path to graduation ------------------------------ */
export function GraduationPlan({ a }: { a: Academics }) {
  return (
    <Card>
      <CardHead title="Path to graduation" hint={a.failed.length ? `Courses still needed, including ${a.failed.length} to retake after an F.` : "Courses still needed, placed in the terms the study plan recommends."} />
      {a.plan.length === 0 ? (
        <p className="text-[13.5px] text-ink-3">Everything else is in progress this term.</p>
      ) : (
        <ol className="relative space-y-5 border-l border-dashed border-ink/15 pl-5">
          {a.plan.map((t, i) => (
            <li key={t.term} className="relative">
              <span className={clsx("absolute -left-[27px] top-1 size-3 rounded-full border-2 border-white", i === 0 ? "bg-lime-deep" : "bg-ink/25")} />
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-semibold">{t.term}</h3>
                <span className="text-[12.5px] text-ink-3 tnum">{t.courses.reduce((s, c) => s + c.credits, 0)} credits</span>
              </div>
              <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {t.courses.map((c) => (
                  <li key={c.code} className={clsx("flex items-center gap-2.5 rounded-xl border px-3 py-2", a.failed.some((f) => f.course_code === c.code) ? "border-seal/30 bg-seal-soft/60" : "border-line bg-white")}>
                    <Mono className="w-[70px] shrink-0">{fmtCode(c.code)}</Mono>
                    <span className="min-w-0 truncate text-[13.5px]">{c.title}</span>
                    {a.failed.some((f) => f.course_code === c.code) && <span className="ml-auto shrink-0 text-[11.5px] font-medium text-seal">Retake</span>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
          <li className="relative">
            <span className="absolute -left-[29px] top-0.5 grid size-4 place-items-center rounded-full bg-ink"><GraduationCap className="size-2.5 text-lime" /></span>
            <p className="text-[13.5px] font-semibold">Graduation, {a.graduation}</p>
          </li>
        </ol>
      )}
    </Card>
  );
}

/* ------------------------------ Weekly timetable ------------------------------ */
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export function Timetable({ courses }: { courses: Enrollment[] }) {
  const start = 9 * 60, end = 16 * 60, rowH = 46;
  const gridH = ((end - start) / 60) * rowH + 10;
  const today = new Date().toLocaleDateString("en-US", { weekday: "short", timeZone: "Asia/Bahrain" });
  const items = courses.filter((c) => MEETINGS[c.course_code]);
  return (
    <Card>
      <CardHead title="Weekly schedule" hint={`${CURRENT_TERM}, Sunday to Thursday. Last day of classes is 15 December.`} />
      <div className="overflow-x-auto">
        <div className="grid min-w-[560px] grid-cols-[44px_repeat(5,1fr)]">
          <div />
          {DAYS.map((d) => (
            <div key={d} className={clsx("pb-2 text-center text-[12.5px] font-medium", d === today ? "text-ink" : "text-ink-3")}>
              {d === today ? <span className="rounded-full bg-ink px-2.5 py-0.5 text-white">{d}</span> : d}
            </div>
          ))}
          <div className="relative" style={{ height: gridH }}>
            {Array.from({ length: (end - start) / 60 + 1 }, (_, i) => (
              <span key={i} className="absolute right-2 -translate-y-1/2 text-[11px] text-ink-3 tnum" style={{ top: i * rowH }}>{9 + i}:00</span>
            ))}
          </div>
          {DAYS.map((d) => (
            <div key={d} className={clsx("relative border-l border-line", d === today && "bg-lime/10")} style={{ height: gridH }}>
              {Array.from({ length: (end - start) / 60 }, (_, i) => <span key={i} className="absolute inset-x-0 border-t border-dashed border-ink/[0.06]" style={{ top: i * rowH }} />)}
              {items.filter((c) => MEETINGS[c.course_code].days.includes(d)).map((c) => {
                const m = MEETINGS[c.course_code];
                return (
                  <div
                    key={c.id}
                    title={`${c.title}, ${m.start}–${m.end}, ${m.room}`}
                    className={clsx("absolute inset-x-1 overflow-hidden rounded-xl border px-2 py-1.5", toneFor(c.course_code))}
                    style={{ top: ((toMin(m.start) - start) / 60) * rowH + 2, height: ((toMin(m.end) - toMin(m.start)) / 60) * rowH - 4 }}
                  >
                    <p className="font-mono text-[11px] font-semibold">{fmtCode(c.course_code)}</p>
                    <p className="truncate text-[11px] opacity-80">{m.start} {m.room}</p>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------ Final exams ------------------------------ */
export function ExamList({ courses }: { courses: Enrollment[] }) {
  const today = todayISO();
  const exams = courses
    .filter((c) => MEETINGS[c.course_code])
    .map((c) => ({ c, m: MEETINGS[c.course_code], d: MEETINGS[c.course_code].exam.slice(0, 10) }))
    .sort((x, y) => x.m.exam.localeCompare(y.m.exam));
  const label = (d: string) => {
    const days = Math.round((new Date(d).getTime() - new Date(today).getTime()) / 86400000);
    return days < 0 ? "done" : days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  };
  return (
    <Card>
      <CardHead title="Final exams" hint="Fall 2026 exam schedule. Bring your university ID." />
      <ul className="space-y-2">
        {exams.map(({ c, m, d }) => {
          const l = label(d);
          return (
            <li key={c.id} className={clsx("flex items-center gap-3 rounded-2xl p-3", l === "today" ? "bg-lime/50" : l === "done" ? "opacity-50" : "bg-ink/[0.03]")}>
              <div className="w-11 shrink-0 text-center">
                <p className="text-[11px] uppercase text-ink-3">{new Date(m.exam).toLocaleDateString("en-GB", { month: "short" })}</p>
                <p className="font-display text-[24px] leading-none tnum">{new Date(m.exam).getDate()}</p>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium">{c.title}</p>
                <p className="flex flex-wrap items-center gap-1 text-[12px] text-ink-3"><span className="font-mono">{fmtCode(c.course_code)}</span>{m.exam.slice(11)} to {m.examEnd}<MapPin className="ml-1 size-3" />{m.examRoom}{m.examNote && <span className="ml-1 font-medium text-sea">{m.examNote}</span>}</p>
              </div>
              <Badge tone={l === "today" ? "ink" : l === "done" ? "neutral" : "sea"}>{l}</Badge>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/* ------------------------------ Academic calendar ------------------------------ */
const KIND_STYLE: Record<CalKind, string> = { exam: "bg-lime-deep", break: "bg-amber/70", deadline: "bg-seal/70", term: "bg-sea/70" };
export function AcademicCalendar() {
  const today = todayISO();
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const iso = (d: number) => `${month}-${String(d).padStart(2, "0")}`;
  const eventsOn = (d: string) => CALENDAR.filter((e) => d >= e.date && d <= (e.end ?? e.date));
  const shift = (n: number) => {
    const t = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`);
  };
  const upcoming = CALENDAR.filter((e) => (e.end ?? e.date) >= today).slice(0, 4);
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[17px] font-semibold">{first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</h2>
        <div className="flex gap-1">
          <button onClick={() => shift(-1)} className="grid size-8 place-items-center rounded-full hover:bg-ink/5" aria-label="Previous month"><ChevronLeft className="size-4" /></button>
          <button onClick={() => shift(1)} className="grid size-8 place-items-center rounded-full hover:bg-ink/5" aria-label="Next month"><ChevronRight className="size-4" /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11.5px] text-ink-3">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i} className="pb-1">{d}</span>)}
        {Array.from({ length: first.getUTCDay() }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = iso(i + 1);
          const ev = eventsOn(d);
          return (
            <span
              key={d}
              title={ev.map((e) => e.title).join(", ") || undefined}
              className={clsx(
                "relative grid aspect-square place-items-center rounded-lg text-[12.5px] tnum",
                d === today ? "bg-ink font-semibold text-white" : ev.some((e) => e.kind === "exam") ? "bg-lime/40 text-ink" : "text-ink-2",
              )}
            >
              {i + 1}
              {ev.length > 0 && d !== today && <span className={clsx("absolute bottom-1 size-1 rounded-full", KIND_STYLE[ev[0].kind])} />}
            </span>
          );
        })}
      </div>
      <ul className="mt-4 space-y-2 border-t border-line pt-3">
        {upcoming.map((e) => (
          <li key={e.title} className="flex items-start gap-2.5 text-[13px]">
            <span className={clsx("mt-1.5 size-2 shrink-0 rounded-full", KIND_STYLE[e.kind])} />
            <span className="flex-1">{e.title}</span>
            <span className="shrink-0 text-ink-3 tnum">
              {new Date(e.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
              {e.end ? `–${new Date(e.end).getDate()}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
