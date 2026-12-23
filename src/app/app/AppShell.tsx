"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { LogOut, ShieldCheck, Clock3 } from "lucide-react";
import { BrandMark } from "@/components/Brand";
import { Avatar, Button, DemoCodeCtx, ToastProvider } from "@/components/ui";
import { NotificationCenter } from "@/components/notifications";
import { UserCtx, type User } from "@/components/user";
import { api } from "@/lib/api";
import { clearDrafts } from "@/lib/drafts";
import { ROLE_LABEL } from "@/lib/format";

const NAV: Record<string, { href: string; label: string }[]> = {
  student: [
    { href: "/app", label: "Overview" },
    { href: "/app/record", label: "My record" },
    { href: "/app/advising", label: "Advising" },
  ],
  advisor: [
    { href: "/app", label: "Overview" },
    { href: "/app/advising", label: "Advising" },
    { href: "/app/corrections", label: "Corrections" },
  ],
  registrar: [
    { href: "/app/corrections", label: "Corrections" },
    { href: "/app/assignments", label: "Assignments" },
  ],
  auditor: [
    { href: "/app", label: "Security console" },
    { href: "/app/audit", label: "Full activity log" },
  ],
};

function navFor(roles: string[]) {
  const seen = new Set<string>();
  const items = roles.flatMap((r) => NAV[r] ?? []).filter((i) => !seen.has(i.href) && seen.add(i.href));
  if (roles.length === 1 && roles[0] === "registrar") return [{ href: "/app", label: "Corrections" }, NAV.registrar[1]];
  return items;
}

const WARN_AT = 120; // seconds left when the timeout warning opens

function SessionClock({ exp }: { exp: number }) {
  // Starts empty and fills in after mount, so the server and browser render the same markup.
  const [left, setLeft] = useState<number | null>(null);
  const warning = useRef<HTMLDialogElement>(null);
  const warned = useRef(false);
  useEffect(() => {
    const tick = () => {
      const l = exp - Math.floor(Date.now() / 1000);
      setLeft(l);
      if (l <= 0) window.location.href = "/login?expired=1";
      else if (l <= WARN_AT && !warned.current) {
        warned.current = true;
        // showModal() puts the warning in the top layer, above any dialog already open.
        const d = warning.current;
        if (d && !d.open) d.showModal();
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [exp]);
  const m = left === null ? 0 : Math.max(0, Math.floor(left / 60));
  const s = left === null ? 0 : Math.max(0, left % 60);
  const time = left === null ? "--:--" : `${m}:${String(s).padStart(2, "0")}`;
  const warn = left !== null && left < 180;
  return (
    <>
      <span
        title="Sessions last 15 minutes (SR05). You'll be asked to sign in again when this reaches zero."
        className={clsx("inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium tnum", warn ? "bg-amber-soft text-amber" : "frost text-ink-2")}
      >
        <Clock3 className="size-3.5" aria-hidden />
        {time}
        <span className="sr-only">left in this session</span>
      </span>
      <dialog
        ref={warning}
        role="alertdialog"
        aria-labelledby="session-warning-title"
        aria-describedby="session-warning-body"
        className="m-auto w-[min(440px,calc(100vw-24px))] rounded-[26px] border-2 border-amber bg-[#fbfcfd] p-0 text-ink shadow-[0_40px_100px_-30px_rgb(20_33_43/0.45)]"
      >
        <div className="p-6 sm:p-7">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-amber"><Clock3 className="size-4" aria-hidden /> Session ending</p>
          <h2 id="session-warning-title" className="mt-2 font-display text-[28px] leading-tight">Your session ends in <span className="tnum">{time}</span></h2>
          <p id="session-warning-body" className="mt-3 text-[14px] leading-relaxed text-ink-2">
            For security, sessions last 15 minutes. Send what you are writing now, or sign in again afterwards: an unsent question, reply or correction justification is kept in this browser tab and comes back when you reopen it.
          </p>
          <div className="mt-6 flex justify-end">
            <Button tone="primary" autoFocus onClick={() => warning.current?.close()}>OK</Button>
          </div>
        </div>
      </dialog>
    </>
  );
}

function UserMenu({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const signOut = async () => {
    setBusy(true);
    clearDrafts();
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.href = "/login";
  };
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="rounded-full" aria-haspopup="menu" aria-expanded={open} aria-label="Account menu">
        <Avatar id={user.id} name={user.name} size={38} />
      </button>
      {open && (
        <div role="menu" className="rise absolute right-0 top-12 z-40 w-64 rounded-2xl border border-white/80 bg-[#fbfcfd] p-2 shadow-[0_24px_60px_-20px_rgb(20_33_43/0.45)]">
          <div className="px-3 py-2.5">
            <p className="font-semibold leading-tight">{user.honorific ? `${user.honorific} ${user.name}` : user.name}</p>
            <p className="mt-0.5 text-[12.5px] text-ink-3">{user.roles.map((r) => ROLE_LABEL[r]).join(" and ")}</p>
            <p className="mt-1 font-mono text-[11.5px] text-ink-3">{user.id}</p>
          </div>
          <div className="my-1 h-px bg-line" />
          <Link role="menuitem" href="/app/account" onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[14px] hover:bg-ink/5">
            <ShieldCheck className="size-4 text-ink-3" /> Account and security
          </Link>
          <button role="menuitem" onClick={signOut} disabled={busy} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[14px] hover:bg-ink/5">
            <LogOut className="size-4 text-ink-3" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

const ROLE_TITLE: Record<string, [string, string]> = {
  auditor: ["Security", "Security console"],
  registrar: ["Registrar", "Registrar office"],
  advisor: ["Advisor", "Advisor workspace"],
  student: ["Student", "Student portal"],
};
const primaryRole = (roles: string[]) => ["auditor", "registrar", "advisor", "student"].find((r) => roles.includes(r)) ?? "student";
// Users holding several roles see all of them, e.g. "Advisor and registrar".
const roleChip = (roles: string[], single: string) => {
  const names = Object.entries(ROLE_TITLE).reverse().filter(([r]) => roles.includes(r)).map(([, [n]], i) => (i === 0 ? n : n.toLowerCase()));
  return names.length < 2 ? single : new Intl.ListFormat("en", { type: "conjunction" }).format(names);
};

export function AppShell({ user, children }: { user: User; children: ReactNode }) {
  const path = usePathname();
  const items = navFor(user.roles);
  const role = primaryRole(user.roles);
  const [mark, single] = ROLE_TITLE[role];
  const chip = roleChip(user.roles, single);
  // Drafts saved by someone else who used this tab are never shown and are removed.
  useEffect(() => clearDrafts(user.id), [user.id]);
  const active = (href: string) => (href === "/app" ? path === "/app" : path.startsWith(href));
  return (
    <UserCtx.Provider value={user}>
      <DemoCodeCtx.Provider value={!!user.demoCode}>
      <ToastProvider>
        {role === "auditor" && <div className="console-sky" aria-hidden />}
        <div className={clsx("role-mark", role === "auditor" && "on-night")} aria-hidden>{mark}</div>
        <div className={clsx("mx-auto max-w-[1320px] px-3 pb-10 pt-4 sm:px-6 sm:pt-6", role === "auditor" && "console")}>
          <div className="sheet rounded-[32px] p-3 sm:p-5">
            <header className="flex flex-wrap items-center gap-3 px-1 pb-4 sm:flex-nowrap sm:px-2">
              <Link href="/app" className="flex items-center gap-2.5 pr-2">
                <BrandMark size={34} />
                <span className="brand-word text-[19px] font-semibold tracking-[0.02em]">SRAS</span>
              </Link>
              <span className={clsx("rounded-full px-3 py-1 text-[12.5px] font-semibold", role === "auditor" ? "bg-lime text-lime-ink" : "bg-ink text-white")}>{chip}</span>
              <nav className="order-last w-full overflow-x-auto sm:order-none sm:mx-auto sm:w-auto" aria-label="Main">
                <ul className="frost flex w-max gap-1 rounded-full p-1">
                  {items.map((i) => (
                    <li key={i.href}>
                      <Link
                        href={i.href}
                        aria-current={active(i.href) ? "page" : undefined}
                        className={clsx(
                          "block rounded-full px-4 py-2 text-[13.5px] font-medium transition-colors",
                          active(i.href) ? "bg-ink text-white" : "text-ink-2 hover:bg-white/70 hover:text-ink",
                        )}
                      >
                        {i.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
              <div className="ml-auto flex items-center gap-2 sm:ml-0">
                <SessionClock exp={user.exp} />
                <NotificationCenter />
                <UserMenu user={user} />
              </div>
            </header>
            <main className="px-0.5 sm:px-1">{children}</main>
          </div>
          <p className="shell-note mt-4 px-4 text-center text-[12px] text-ink-2/80">
            Synthetic data for the CYBR460 demonstration. Names are used with the class&apos;s agreement; no grade or contact detail here is real.
          </p>
        </div>
      </ToastProvider>
      </DemoCodeCtx.Provider>
    </UserCtx.Provider>
  );
}
