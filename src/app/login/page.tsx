import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Smartphone, TimerReset, Link2 } from "lucide-react";
import { getSession } from "@/server/gateway/session";
import { demoMfaBypass } from "@/server/config";
import { Brand } from "@/components/Brand";
import { LoginFlow } from "./LoginFlow";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  if (await getSession()) redirect("/app");
  const { expired } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-[1240px] flex-col px-5 py-6 sm:px-8">
      <header className="flex items-center justify-between">
        <Brand />
        <div className="flex items-center gap-2">
          <span className="frost hidden rounded-full px-3.5 py-1.5 text-[12.5px] text-ink-2 sm:inline">Demo environment with synthetic data</span>
          <Link href="/guide" className="rounded-full bg-white/80 px-3.5 py-1.5 text-[12.5px] font-medium text-ink hover:bg-white">Demo guide</Link>
        </div>
      </header>

      <div className="grid flex-1 items-center gap-10 py-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16">
        <section className="rise max-w-[600px]">
          <h1 className="font-display text-[44px] leading-[1.02] sm:text-[64px]">
            Student records, opened only by the people meant to see them.
          </h1>
          <p className="mt-6 max-w-[520px] text-[16px] leading-relaxed text-ink-2">
            Atrium is the CYBR460 prototype for secure student records and academic advising. Advisors propose grade corrections,
            registrars decide them, and every decision is written to an audit log that can&apos;t be quietly edited.
          </p>
          <ul className="mt-9 grid gap-4 text-[14px] text-ink-2 sm:grid-cols-3 sm:gap-5">
            <li className="flex gap-3 sm:flex-col sm:gap-2.5">
              <Smartphone className="size-5 shrink-0 text-ink" aria-hidden />
              Two-step sign-in with an authenticator app, set up the first time you sign in.
            </li>
            <li className="flex gap-3 sm:flex-col sm:gap-2.5">
              <TimerReset className="size-5 shrink-0 text-ink" aria-hidden />
              Sessions last 15 minutes. Signing out revokes yours at once.
            </li>
            <li className="flex gap-3 sm:flex-col sm:gap-2.5">
              <Link2 className="size-5 shrink-0 text-ink" aria-hidden />
              Each access decision is chained into a tamper-evident log.
            </li>
          </ul>
        </section>

        <div className="w-full max-w-[460px] justify-self-center lg:justify-self-end">
          <LoginFlow expired={expired === "1"} demoCode={demoMfaBypass()} />
        </div>
      </div>

      <footer className="text-[12.5px] text-ink-3">
        CYBR460 Secure Software Design and Engineering, Fall 2026. Wasan A., Hana W., Salman S. and Hamza A.
      </footer>
    </main>
  );
}
