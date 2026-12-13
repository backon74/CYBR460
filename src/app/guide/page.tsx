import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/Brand";

export const metadata: Metadata = { title: "Demo guide" };

const ACCOUNTS: { who: string; role: string; users: [string, string][] }[] = [
  { who: "Dr. Syeda Samar Batool Shirazi", role: "Advisor, plus registrar and auditor demo logins", users: [["syeda.advisor", "Advisor"], ["syeda.registrar", "Registrar"], ["syeda.auditor", "Security & data protection"]] },
  { who: "Test accounts", role: "One per role, safe to use for anything", users: [["student.test", "Student"], ["advisor.test", "Advisor"], ["registrar.test", "Registrar"], ["auditor.test", "Security & data protection"], ["omar.test", "Advisor and registrar (separation of duties)"]] },
  { who: "Project team", role: "Registrar, auditor and two students", users: [["hamza.test", "Registrar"], ["hana.test", "Security & data protection"], ["wasan.test", "Student"], ["salman.test", "Student"]] },
  { who: "Classmates", role: "Students (shown as first name and last initial)", users: [["ghadah.test", "Student"], ["daniah.test", "Student"], ["saleh.test", "Student"]] },
];

const STEPS: { title: string; who: string; body: string; req: string }[] = [
  { title: "Sign in with two-step verification", who: "Any account", body: "The first sign-in shows a QR code for an authenticator app; later sign-ins ask for the 6-digit code. No app with you? For this demo, 000000 is accepted at every code prompt. Five wrong passwords lock that username for five minutes.", req: "SR05" },
  { title: "Try to open someone else's record", who: "student.test", body: "Open My record, then change the ID at the end of the address (for example /app/students/S24000587). The server refuses, shows nothing about that student, and logs the attempt.", req: "SR01, T01" },
  { title: "Propose a grade correction", who: "advisor.test or syeda.advisor", body: "Open an advisee from Overview, choose Correct on a graded course, pick a grade and write a justification. Advisors have no way to change a grade directly.", req: "SR02, SR03" },
  { title: "Approve it as the registrar", who: "registrar.test or syeda.registrar", body: "A notification chimes when the request arrives. Approve it with a fresh code. The advisor and the student are notified instantly, and the student sees a \"your grade has changed\" pop-up (also at their next sign-in).", req: "SR03, SR08" },
  { title: "Watch separation of duties hold", who: "omar.test", body: "Dr. Omar Haddad is both advisor and registrar. In Corrections, switch to Registrar queue and try to approve his own pending request for Isa M. The server refuses.", req: "SR03, ARF-03" },
  { title: "Trigger and review an alert", who: "student.test, then auditor.test", body: "As a student, open five other students' records. The auditor hears an alarm and sees a HIGH alert on the Security console. Then press Check the log, and Pretend it was edited to see tampering caught.", req: "SR04, SR09" },
  { title: "Break a dependency on purpose", who: "auditor.test", body: "On the Security console, step 3, break the sign-in service (for example Send a fake pass) and try to sign in from a private window. Nobody gets in. The switch turns itself off after two minutes.", req: "SR07, T07" },
];

export default function Guide() {
  return (
    <main className="mx-auto max-w-[1120px] px-5 py-6 sm:px-8">
      <header className="flex items-center justify-between">
        <Brand />
        <Link href="/login" className="rounded-full bg-ink px-4 py-2 text-[13.5px] font-medium text-white">Sign in</Link>
      </header>
      <section className="rise mt-12 max-w-[680px]">
        <h1 className="font-display text-[46px] leading-[1.03] sm:text-[60px]">A walk through SRAS in seven steps.</h1>
        <p className="mt-5 text-[16px] leading-relaxed text-ink-2">
          Every account below uses the password the team shared with you. Grades, phone numbers, e-mail addresses and audit events are synthetic; classmates&apos; names are used with their agreement.
        </p>
      </section>

      <div className="mt-10 grid gap-4 lg:grid-cols-[1fr_1.35fr]">
        <section className="sheet h-max rounded-[28px] p-5 sm:p-6">
          <h2 className="text-[17px] font-semibold">Demo accounts</h2>
          <div className="mt-4 space-y-5">
            {ACCOUNTS.map((g) => (
              <div key={g.who}>
                <p className="font-medium">{g.who}</p>
                <p className="text-[12.5px] text-ink-3">{g.role}</p>
                <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-white/80 bg-white/80">
                  {g.users.map(([u, r]) => (
                    <li key={u} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <span className="font-mono text-[13px]">{u}</span>
                      <span className="text-right text-[12.5px] text-ink-3">{r}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section className="card rounded-[28px] p-5 sm:p-7">
          <h2 className="text-[17px] font-semibold">Suggested path</h2>
          <ol className="mt-5 space-y-6">
            {STEPS.map((s, i) => (
              <li key={s.title} className="grid grid-cols-[28px_1fr] gap-3">
                <span className="grid size-7 place-items-center rounded-full bg-ink text-[12.5px] font-semibold text-white">{i + 1}</span>
                <div>
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <h3 className="font-semibold">{s.title}</h3>
                    <span className="text-[12.5px] text-ink-3">{s.who}</span>
                  </div>
                  <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{s.body}</p>
                  <p className="mt-1.5 font-mono text-[11.5px] text-sea">{s.req}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
      <footer className="mt-10 text-[12.5px] text-ink-3">CYBR460 Secure Software Design and Engineering, Fall 2026.</footer>
    </main>
  );
}
