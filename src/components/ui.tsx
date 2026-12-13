"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from "react";
import clsx from "clsx";
import { X, ShieldAlert, Check, AlertTriangle, Info } from "lucide-react";

/* ---------------------------------- Buttons ---------------------------------- */
type Tone = "primary" | "approve" | "secondary" | "ghost" | "danger";
export function Button({
  tone = "secondary",
  size = "md",
  className,
  loading,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; size?: "sm" | "md" | "lg"; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={clsx(
        "inline-flex items-center justify-center gap-2 rounded-full font-medium transition-[background,color,box-shadow,transform] duration-150 ease-out active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100 whitespace-nowrap",
        size === "sm" && "h-8 px-3.5 text-[13px]",
        size === "md" && "h-10 px-4.5 text-sm",
        size === "lg" && "h-12 px-6 text-[15px]",
        tone === "primary" && "bg-ink text-white hover:bg-[#22323f] shadow-[0_6px_16px_-8px_rgb(20_33_43/0.6)]",
        tone === "approve" && "bg-lime text-lime-ink hover:bg-lime-deep",
        tone === "secondary" && "bg-white/90 text-ink border border-line hover:bg-white",
        tone === "ghost" && "text-ink-2 hover:bg-ink/5 hover:text-ink",
        tone === "danger" && "bg-seal-soft text-seal hover:bg-[#f7d4ce]",
        className,
      )}
    >
      {loading && <span className="size-3.5 rounded-full border-2 border-current border-r-transparent animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

/* ---------------------------------- Badges ---------------------------------- */
type BadgeTone = "neutral" | "lime" | "sea" | "seal" | "amber" | "moss" | "ink";
export function Badge({ tone = "neutral", children, className, dot }: { tone?: BadgeTone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 h-6 text-[12px] font-medium whitespace-nowrap",
        tone === "neutral" && "bg-ink/[0.06] text-ink-2",
        tone === "lime" && "bg-lime text-lime-ink",
        tone === "sea" && "bg-sea-soft text-sea",
        tone === "seal" && "bg-seal-soft text-seal",
        tone === "amber" && "bg-amber-soft text-amber",
        tone === "moss" && "bg-moss-soft text-moss",
        tone === "ink" && "bg-ink text-white",
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, [BadgeTone, string]> = {
    pending: ["amber", "Waiting for registrar"],
    approving: ["amber", "Being decided"],
    approved: ["moss", "Approved"],
    rejected: ["seal", "Rejected"],
    failed: ["neutral", "Closed"],
    open: ["amber", "Waiting"],
    answered: ["moss", "Answered"],
    closed: ["neutral", "Closed"],
    acknowledged: ["sea", "Acknowledged"],
    resolved: ["moss", "Resolved"],
  };
  const [tone, label] = map[status] ?? ["neutral", status];
  return <Badge tone={tone} dot>{label}</Badge>;
}

export function GradeChip({ grade, size = "md" }: { grade: string | null; size?: "md" | "lg" }) {
  if (!grade) return <Badge tone="sea">In progress</Badge>;
  const tier = grade.startsWith("A") ? "a" : grade.startsWith("B") ? "b" : grade.startsWith("C") ? "c" : "d";
  return (
    <span
      className={clsx(
        "inline-flex items-center justify-center rounded-lg font-semibold tnum",
        size === "md" ? "h-7 min-w-9 px-2 text-[13px]" : "h-11 min-w-14 px-3 text-xl",
        tier === "a" && "bg-moss-soft text-moss",
        tier === "b" && "bg-sea-soft text-sea",
        tier === "c" && "bg-amber-soft text-amber",
        tier === "d" && "bg-seal-soft text-seal",
      )}
    >
      {grade}
    </span>
  );
}

/* ---------------------------------- Avatar ---------------------------------- */
const AVATAR_TONES = ["#d9e6ee:#2b6487", "#e2efe5:#2c6e47", "#f5e8d6:#8a5a14", "#e8e3ef:#56457a", "#f2e1dc:#94402f", "#e4e8ea:#3d4b56"];
export function Avatar({ id, name, size = 36, className }: { id: string; name: string; size?: number; className?: string }) {
  const initials = name.replace(/^(Dr\.?\s+)/, "").split(" ").filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  const hash = [...id].reduce((s, c) => s + c.charCodeAt(0), 0);
  const [bg, fg] = AVATAR_TONES[hash % AVATAR_TONES.length].split(":");
  const style = { width: size, height: size, fontSize: Math.round(size * 0.36) };
  return (
    <span style={{ ...style, background: bg, color: fg }} className={clsx("inline-flex shrink-0 items-center justify-center rounded-full font-semibold ring-2 ring-white tracking-tight", className)} aria-hidden>
      {initials}
    </span>
  );
}

/* ---------------------------------- Layout bits ---------------------------------- */
export function Card({ children, className, as: As = "section" }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" }) {
  return <As className={clsx("card rounded-[22px] p-5 sm:p-6", className)}>{children}</As>;
}

export function CardHead({ title, hint, action }: { title: ReactNode; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] text-ink-3">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink/10 px-6 py-10 text-center">
      {icon && <div className="mb-3 text-ink-3">{icon}</div>}
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 max-w-sm text-[13px] text-ink-3">{children}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("skeleton", className)} />;
}

export function Rows({ n = 4 }: { n?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: n }, (_, i) => (
        <Skeleton key={i} className="h-11" />
      ))}
    </div>
  );
}

export function Notice({ tone = "sea", title, children }: { tone?: "sea" | "seal" | "amber" | "moss"; title?: string; children: ReactNode }) {
  const Icon = tone === "seal" ? ShieldAlert : tone === "amber" ? AlertTriangle : tone === "moss" ? Check : Info;
  return (
    <div
      role={tone === "seal" ? "alert" : "status"}
      className={clsx(
        "flex gap-3 rounded-2xl px-4 py-3 text-[13.5px]",
        tone === "sea" && "bg-sea-soft text-sea",
        tone === "seal" && "bg-seal-soft text-seal",
        tone === "amber" && "bg-amber-soft text-amber",
        tone === "moss" && "bg-moss-soft text-moss",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        {title && <p className="font-semibold">{title}</p>}
        <div className={clsx(title && "mt-0.5", "opacity-95")}>{children}</div>
      </div>
    </div>
  );
}

/* ---------------------------------- Forms ---------------------------------- */
export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13px] font-medium text-ink-2">
        {label}
      </label>
      {children}
      {error ? <p className="text-[12.5px] text-seal">{error}</p> : hint ? <p className="text-[12.5px] text-ink-3">{hint}</p> : null}
    </div>
  );
}

export const fieldBase =
  "rounded-xl border border-line bg-white/95 px-3.5 h-11 text-[15px] text-ink placeholder:text-ink-3/70 outline-none transition-shadow focus:border-sea/40 focus:shadow-[0_0_0_4px_rgb(43_100_135/0.12)]";
export const inputCls = `w-full ${fieldBase}`;

export function CodeInput({ value, onChange, autoFocus, id }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; id?: string }) {
  return (
    <input
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      autoFocus={autoFocus}
      placeholder="000000"
      aria-label="6-digit authenticator code"
      className="w-full rounded-2xl border border-line bg-white px-4 h-14 text-center font-mono text-[26px] tracking-[0.5em] tnum text-ink outline-none placeholder:text-ink/15 focus:border-sea/40 focus:shadow-[0_0_0_4px_rgb(43_100_135/0.12)]"
    />
  );
}

/* ---------------------------------- Dialog ---------------------------------- */
export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      className={clsx(
        "m-auto rounded-[26px] border border-white/80 bg-[#fbfcfd] p-0 text-ink shadow-[0_40px_100px_-30px_rgb(20_33_43/0.45)] backdrop:bg-transparent",
        wide ? "w-[min(720px,calc(100vw-24px))]" : "w-[min(560px,calc(100vw-24px))]",
      )}
    >
      {open && (
        <div className="rise p-6 sm:p-7">
          <div className="mb-5 flex items-start justify-between gap-4">
            <h2 className="font-display text-[28px] leading-tight">{title}</h2>
            <button onClick={onClose} className="grid size-9 place-items-center rounded-full text-ink-3 hover:bg-ink/5 hover:text-ink" aria-label="Close">
              <X className="size-4.5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/* ---------------------------------- Toasts ---------------------------------- */
type ToastT = { id: number; tone: "moss" | "seal" | "sea"; text: string };
const ToastCtx = createContext<(tone: ToastT["tone"], text: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastT[]>([]);
  const push = useCallback((tone: ToastT["tone"], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === "seal" ? 6500 : 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex flex-col items-center gap-2 px-4" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="rise pointer-events-auto flex items-center gap-2.5 rounded-full bg-ink px-4 py-2.5 text-[13.5px] text-white shadow-[0_16px_40px_-12px_rgb(20_33_43/0.6)]">
            <span className={clsx("size-2 rounded-full", t.tone === "moss" && "bg-lime", t.tone === "seal" && "bg-[#ff8a7a]", t.tone === "sea" && "bg-[#9cc8e4]")} />
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------------------------------- Demo second factor ---------------------------------- */
export const DemoCodeCtx = createContext(false);
export function DemoCodeHint({ className }: { className?: string }) {
  const on = useContext(DemoCodeCtx);
  if (!on) return null;
  return (
    <p className={clsx("rounded-xl bg-lime/45 px-3 py-2 text-[12.5px] text-lime-ink", className)}>
      No authenticator app? This demo also accepts <span className="font-mono font-semibold tracking-wider">000000</span>. A real code works too.
    </p>
  );
}

/* ---------------------------------- Misc ---------------------------------- */
export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx("font-mono text-[12.5px] text-ink-2", className)}>{children}</span>;
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="inline-flex rounded-full bg-ink/[0.06] p-1" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx("h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors", value === o.value ? "bg-white text-ink shadow-sm" : "text-ink-2 hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
