"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, Bell, BellRing, CheckCircle2, Inbox, MessageCircle, ShieldAlert, Sparkles, Volume2, VolumeX, X, XCircle, Users } from "lucide-react";
import { api } from "@/lib/api";
import { announce } from "@/lib/live";
import { play, setSoundOn, soundOn } from "@/lib/sound";
import { timeAgo } from "@/lib/format";
import { fmtCode } from "@/lib/catalog";
import { GradeChip } from "./ui";

interface N { id: number; kind: string; title: string; body: string; data: Record<string, string>; created_at: string; read_at: string | null }

const LOOK: Record<string, { icon: typeof Bell; tone: string; ring: string; sound: "success" | "info" | "alert" | "soft"; href: string; cta: string; sticky?: boolean }> = {
  "correction.approved": { icon: CheckCircle2, tone: "bg-moss text-white", ring: "ring-moss/30", sound: "success", href: "/app/corrections", cta: "See corrections", sticky: true },
  "correction.rejected": { icon: XCircle, tone: "bg-seal text-white", ring: "ring-seal/30", sound: "soft", href: "/app/corrections", cta: "See corrections", sticky: true },
  "correction.closed": { icon: XCircle, tone: "bg-amber text-white", ring: "ring-amber/30", sound: "soft", href: "/app/corrections", cta: "See corrections", sticky: true },
  "correction.new": { icon: Inbox, tone: "bg-ink text-lime", ring: "ring-ink/20", sound: "info", href: "/app/corrections", cta: "Review now", sticky: true },
  "advising.new": { icon: MessageCircle, tone: "bg-sea text-white", ring: "ring-sea/30", sound: "info", href: "/app/advising", cta: "Open inbox" },
  "advising.reply": { icon: MessageCircle, tone: "bg-sea text-white", ring: "ring-sea/30", sound: "info", href: "/app/advising", cta: "Read reply" },
  "alert.raised": { icon: ShieldAlert, tone: "bg-seal text-white", ring: "ring-seal/40", sound: "alert", href: "/app", cta: "Review alert", sticky: true },
  "assignment.changed": { icon: Users, tone: "bg-ink text-white", ring: "ring-ink/20", sound: "info", href: "/app", cta: "Open overview" },
  "grade.changed": { icon: Sparkles, tone: "bg-lime text-lime-ink", ring: "ring-lime/50", sound: "success", href: "/app/record", cta: "View my record", sticky: true },
};
const look = (k: string) => LOOK[k] ?? LOOK["assignment.changed"];

function GradeModal({ n, onClose }: { n: N; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-ink/35 p-4 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-labelledby="gm-title">
      <div className="pop relative w-full max-w-[520px] overflow-hidden rounded-[30px] bg-[#fbfcfd] p-8 text-center shadow-[0_50px_120px_-30px_rgb(20_33_43/0.6)]">
        <div className="pointer-events-none absolute left-1/2 top-[132px] -translate-x-1/2" aria-hidden>
          <span className="burst absolute -left-[90px] -top-[90px] size-[180px] rounded-full border-[3px] border-lime" />
          <span className="burst absolute -left-[90px] -top-[90px] size-[180px] rounded-full border-[3px] border-lime-deep [animation-delay:180ms]" />
        </div>
        <p className="mx-auto inline-flex items-center gap-1.5 rounded-full bg-lime px-3 py-1 text-[12.5px] font-semibold text-lime-ink"><Sparkles className="size-3.5" /> Grade updated by the registrar</p>
        <h2 id="gm-title" className="mt-4 font-display text-[36px] leading-tight">Your grade has changed</h2>
        <div className="relative mt-6 flex items-center justify-center gap-5">
          <div className="opacity-55 line-through decoration-2"><GradeChip grade={n.data.from} size="lg" /></div>
          <ArrowRight className="size-6 text-ink-3" />
          <div className="pop-late scale-125"><GradeChip grade={n.data.to} size="lg" /></div>
        </div>
        <p className="mt-6 text-[16px] font-medium">{n.data.title ?? fmtCode(n.data.course)}</p>
        <p className="text-[13.5px] text-ink-3">{fmtCode(n.data.course)}, {n.data.term}. Your GPA and transcript are already updated.</p>
        <div className="mt-7 flex justify-center gap-2">
          <button onClick={onClose} className="h-11 rounded-full px-5 text-[14px] font-medium text-ink-2 hover:bg-ink/5">Close</button>
          <Link href="/app/record" onClick={onClose} className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-[14px] font-medium text-white hover:bg-[#1D3A63]">View my record <ArrowRight className="size-4" /></Link>
        </div>
      </div>
    </div>
  );
}

export function NotificationCenter() {
  const [items, setItems] = useState<N[]>([]);
  const [pops, setPops] = useState<N[]>([]);
  const [modal, setModal] = useState<N | null>(null);
  const [open, setOpen] = useState(false);
  const [sound, setSound] = useState(true);
  const seen = useRef<Set<number>>(new Set());
  const first = useRef(true);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => setSound(soundOn()), []);

  const markRead = useCallback((ids: number[]) => {
    if (!ids.length) return;
    setItems((x) => x.map((n) => (ids.includes(n.id) ? { ...n, read_at: new Date().toISOString() } : n)));
    void api("/api/notifications", { body: { ids } }).catch(() => undefined);
  }, []);

  const dismiss = useCallback((n: N) => {
    setPops((p) => p.filter((x) => x.id !== n.id));
    markRead([n.id]);
  }, [markRead]);

  const poll = useCallback(async () => {
    let list: N[];
    try {
      list = await api<N[]>("/api/notifications");
    } catch {
      return;
    }
    setItems(list);
    const fresh = list.filter((n) => !n.read_at && !seen.current.has(n.id)).reverse();
    fresh.forEach((n) => seen.current.add(n.id));
    if (!fresh.length) return;
    // Shown once: mark as read right away so it never pops up again on another page or after a reload.
    void api("/api/notifications", { body: { ids: fresh.map((n) => n.id) } }).catch(() => undefined);
    const kinds = [...new Set(fresh.map((n) => n.kind))];
    kinds.forEach(announce);
    const grade = fresh.find((n) => n.kind === "grade.changed");
    if (grade) setModal((m) => m ?? grade);
    const others = fresh.filter((n) => n.kind !== "grade.changed");
    setPops((p) => [...others, ...p].slice(0, 4));
    // One sound per batch, the most important kind first.
    const order = ["alert.raised", "grade.changed", "correction.approved", "correction.new", "correction.rejected", "correction.closed"];
    const top = order.find((k) => kinds.includes(k)) ?? kinds[0];
    play(look(top).sound);
    // Pop-ups never block the page for long: they hide themselves and stay in the bell's list.
    for (const n of others) setTimeout(() => setPops((p) => p.filter((x) => x.id !== n.id)), look(n.kind).sticky ? 15000 : 10000);
    first.current = false;
  }, [dismiss]);

  useEffect(() => {
    void poll();
    const t = setInterval(poll, 4000);
    const onFocus = () => void poll();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, [poll]);

  useEffect(() => {
    const close = (e: MouseEvent) => panel.current && !panel.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const unread = items.filter((n) => !n.read_at).length;

  return (
    <>
      <div className="relative" ref={panel}>
        <button
          onClick={() => setOpen((o) => !o)}
          className={clsx("frost relative grid size-10 place-items-center rounded-full text-ink-2 transition-transform hover:scale-105 hover:text-ink", unread > 0 && "ring-2 ring-lime")}
          aria-label={`${unread} unread notifications`}
          aria-expanded={open}
        >
          {unread > 0 ? <BellRing className="bell-shake size-4.5 text-ink" /> : <Bell className="size-4.5" />}
          {unread > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-seal px-1 text-[11px] font-semibold text-white tnum">{unread}</span>}
        </button>
        {open && (
          <div className="rise absolute right-0 top-12 z-50 w-[min(380px,calc(100vw-24px))] rounded-[22px] border border-white/80 bg-[#fbfcfd] p-2 shadow-[0_30px_70px_-24px_rgb(20_33_43/0.5)]">
            <div className="flex items-center justify-between px-3 py-2">
              <p className="font-semibold">Notifications</p>
              <div className="flex items-center gap-1">
                <button onClick={() => { setSoundOn(!sound); setSound(!sound); if (!sound) play("info"); }} className="grid size-8 place-items-center rounded-full text-ink-3 hover:bg-ink/5 hover:text-ink" aria-label={sound ? "Mute sounds" : "Turn sounds on"} title={sound ? "Sounds on" : "Sounds off"}>
                  {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
                </button>
                {unread > 0 && <button onClick={() => { markRead(items.filter((n) => !n.read_at).map((n) => n.id)); }} className="rounded-full px-2.5 py-1 text-[12.5px] font-medium text-sea hover:bg-sea-soft">Mark all read</button>}
              </div>
            </div>
            <ul className="max-h-[420px] overflow-y-auto">
              {items.length === 0 && <li className="px-3 py-8 text-center text-[13.5px] text-ink-3">Nothing new. Important changes appear here as they happen.</li>}
              {items.map((n) => {
                const L = look(n.kind);
                return (
                  <li key={n.id}>
                    <Link href={L.href} onClick={() => { markRead([n.id]); setOpen(false); }} className={clsx("flex gap-3 rounded-2xl px-3 py-2.5 hover:bg-ink/[0.04]", !n.read_at && "bg-lime/15")}>
                      <span className={clsx("mt-0.5 grid size-8 shrink-0 place-items-center rounded-full", L.tone)}><L.icon className="size-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13.5px] font-semibold">{n.title}</span>
                        <span className="block text-[12.5px] leading-snug text-ink-2">{n.body}</span>
                        <span className="mt-0.5 block text-[11.5px] text-ink-3">{timeAgo(n.created_at)}</span>
                      </span>
                      {!n.read_at && <span className="mt-2 size-2 shrink-0 rounded-full bg-seal" />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <div className="pointer-events-none fixed right-4 top-4 z-[55] flex w-[min(400px,calc(100vw-32px))] flex-col gap-3 sm:right-6 sm:top-6" aria-live="assertive">
        {pops.map((n) => {
          const L = look(n.kind);
          return (
            <div key={n.id} className={clsx("slide-in pointer-events-auto overflow-hidden rounded-[22px] bg-[#fbfcfd] shadow-[0_28px_60px_-20px_rgb(20_33_43/0.55)] ring-4", L.ring, n.kind === "alert.raised" && "alert-glow")}>
              <div className="flex gap-3.5 p-4">
                <span className={clsx("grid size-11 shrink-0 place-items-center rounded-2xl", L.tone)}><L.icon className="size-5.5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold leading-tight">{n.title}</p>
                  <p className="mt-1 text-[13.5px] leading-snug text-ink-2">{n.body}</p>
                  <div className="mt-3 flex gap-2">
                    <Link href={L.href} onClick={() => dismiss(n)} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12.5px] font-medium text-white hover:bg-[#1D3A63]">{L.cta} <ArrowRight className="size-3.5" /></Link>
                    <button onClick={() => dismiss(n)} className="h-8 rounded-full px-3 text-[12.5px] font-medium text-ink-2 hover:bg-ink/5">Dismiss</button>
                  </div>
                </div>
                <button onClick={() => dismiss(n)} className="grid size-7 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-ink/5" aria-label="Dismiss"><X className="size-4" /></button>
              </div>
              <span className="block h-1 origin-left bg-lime-deep timer-bar" style={{ animationDuration: L.sticky ? "15s" : "10s" }} />
            </div>
          );
        })}
      </div>

      {modal && <GradeModal n={modal} onClose={() => { markRead([modal.id]); setModal(null); }} />}
    </>
  );
}
