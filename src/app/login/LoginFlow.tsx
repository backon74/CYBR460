"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, Copy, Download, ArrowLeft } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { Button, CodeInput, DemoCodeCtx, DemoCodeHint, Field, Notice, inputCls } from "@/components/ui";

type Step = "password" | "verify" | "enroll" | "codes";

export function LoginFlow({ expired, demoCode }: { expired: boolean; demoCode: boolean }) {
  const router = useRouter();
  // Client-side navigation keeps the page's user activation, so notification sounds can play right after sign-in.
  const enterApp = () => { router.replace("/app"); router.refresh(); };
  const [step, setStep] = useState<Step>("password");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [enroll, setEnroll] = useState<{ qr: string; secret: string; account: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (step === "enroll" && !enroll)
      api<{ qr: string; secret: string; account: string }>("/api/auth/mfa/enroll").then(setEnroll, (e) => setErr(e));
  }, [step, enroll]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e as ApiError);
      if ((e as ApiError).code === "mfa_expired" || (e as ApiError).code === "wrong_stage") {
        setStep("password");
        setCode("");
      }
    } finally {
      setBusy(false);
    }
  }

  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await api<{ next: "verify" | "enroll" }>("/api/auth/login", { body: { username, password } });
      setPassword("");
      setCode("");
      setStep(r.next);
    });
  };

  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api("/api/auth/mfa", { body: { code: recovery ? code.trim().toUpperCase() : code } });
      enterApp();
    });
  };

  const submitEnroll = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await api<{ recoveryCodes: string[] }>("/api/auth/mfa/enroll", { body: { code } });
      setCodes(r.recoveryCodes);
      setStep("codes");
    });
  };

  const restart = () => {
    setStep("password");
    setCode("");
    setErr(null);
    setEnroll(null);
    setRecovery(false);
  };

  const download = () => {
    const blob = new Blob([`SRAS recovery codes for ${enroll?.account ?? username}\nEach code works once.\n\n${codes.join("\n")}\n`], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "sras-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <DemoCodeCtx.Provider value={demoCode}>
    <div className="sheet rounded-[30px] p-7 sm:p-9">
      {step === "password" && (
        <form onSubmit={submitPassword} className="rise space-y-5" noValidate>
          <div>
            <h2 className="font-display text-[34px] leading-none">Sign in</h2>
            <p className="mt-2 text-[14px] text-ink-2">Use the account your team gave you.</p>
          </div>
          {expired && !err && <Notice>Your session ended after 15 minutes or you signed out. Sign in again to continue.</Notice>}
          {err && <Notice tone={err.status === 503 ? "amber" : "seal"} title={err.status === 503 ? "Sign-in unavailable" : undefined}>{err.message}{err.requestId && err.status >= 500 && <span className="mt-1 block font-mono text-[11.5px] opacity-75">Ref {err.requestId.slice(0, 8)}</span>}</Notice>}
          <Field label="Username" htmlFor="u">
            <input id="u" className={inputCls} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="for example student.test" required />
          </Field>
          <Field label="Password" htmlFor="p">
            <div className="relative">
              <input id="p" className={`${inputCls} pr-12`} type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-1.5 top-1.5 grid size-8 place-items-center rounded-lg text-ink-3 hover:bg-ink/5 hover:text-ink" aria-label={show ? "Hide password" : "Show password"}>
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Field>
          <Button tone="primary" size="lg" className="w-full" loading={busy} disabled={!username || !password}>
            Continue
          </Button>
        </form>
      )}

      {step === "verify" && (
        <form onSubmit={submitCode} className="rise space-y-5" noValidate>
          <BackLink onClick={restart} />
          <div>
            <h2 className="font-display text-[34px] leading-none">{recovery ? "Use a recovery code" : "Enter your code"}</h2>
            <p className="mt-2 text-[14px] text-ink-2">
              {recovery ? "Each recovery code works once. Use one if you no longer have your phone." : "Open your authenticator app and enter the 6-digit code shown for SRAS."}
            </p>
          </div>
          {err && <Notice tone={err.status === 503 ? "amber" : "seal"}>{err.message}</Notice>}
          {recovery ? (
            <input className={`${inputCls} font-mono text-center text-lg tracking-[0.2em] uppercase h-14`} value={code} onChange={(e) => setCode(e.target.value.slice(0, 9))} placeholder="XXXX-XXXX" autoFocus aria-label="Recovery code" />
          ) : (
            <>
              <CodeInput value={code} onChange={setCode} autoFocus />
              <DemoCodeHint />
            </>
          )}
          <Button tone="primary" size="lg" className="w-full" loading={busy} disabled={recovery ? code.length < 9 : code.length !== 6}>
            Verify and sign in
          </Button>
          <button type="button" onClick={() => { setRecovery((r) => !r); setCode(""); setErr(null); }} className="mx-auto flex items-center gap-1.5 text-[13px] font-medium text-sea hover:underline">
            <KeyRound className="size-3.5" />
            {recovery ? "Use my authenticator app" : "Use a recovery code instead"}
          </button>
        </form>
      )}

      {step === "enroll" && (
        <form onSubmit={submitEnroll} className="rise space-y-5" noValidate>
          <BackLink onClick={restart} />
          <div>
            <h2 className="font-display text-[34px] leading-none">Set up two-step sign-in</h2>
            <p className="mt-2 text-[14px] text-ink-2">Required for every account, once. It takes about a minute.</p>
          </div>
          {err && <Notice tone={err.status === 503 ? "amber" : "seal"}>{err.message}</Notice>}
          <ol className="space-y-4 text-[14px]">
            <li className="flex gap-3">
              <StepNo n={1} />
              <p className="pt-0.5 text-ink-2">Install an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or 1Password.</p>
            </li>
            <li className="flex gap-3">
              <StepNo n={2} />
              <div className="flex-1">
                <p className="pt-0.5 text-ink-2">Scan this code with the app.</p>
                <div className="mt-3 flex items-center gap-4 rounded-2xl bg-white p-4 border border-line">
                  {enroll ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={enroll.qr} alt="QR code for your authenticator app" className="size-[148px] shrink-0" />
                  ) : (
                    <div className="skeleton size-[148px] shrink-0" />
                  )}
                  <div className="min-w-0 text-[12.5px] text-ink-3">
                    <p>Can&apos;t scan? Add an account manually with this key:</p>
                    <p className="mt-1.5 break-all font-mono text-[13px] leading-relaxed text-ink">{enroll?.secret ?? "…"}</p>
                    <p className="mt-1.5">Account: {enroll?.account ?? username}</p>
                  </div>
                </div>
              </div>
            </li>
            <li className="flex gap-3">
              <StepNo n={3} />
              <div className="flex-1 space-y-3">
                <p className="pt-0.5 text-ink-2">Enter the 6-digit code the app shows.</p>
                <CodeInput value={code} onChange={setCode} />
                <DemoCodeHint />
              </div>
            </li>
          </ol>
          <Button tone="primary" size="lg" className="w-full" loading={busy} disabled={code.length !== 6 || (!enroll && !(demoCode && code === "000000"))}>
            Turn on two-step sign-in
          </Button>
        </form>
      )}

      {step === "codes" && (
        <div className="rise space-y-5">
          <div>
            <h2 className="font-display text-[34px] leading-none">Save your recovery codes</h2>
            <p className="mt-2 text-[14px] text-ink-2">If you lose your phone, each of these codes lets you sign in once. This is the only time they&apos;re shown.</p>
          </div>
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-line bg-white p-4">
            {codes.map((c) => (
              <span key={c} className="rounded-lg bg-ink/[0.035] py-2 text-center font-mono text-[14px] tracking-wider">{c}</span>
            ))}
          </div>
          <div className="flex gap-2">
            <Button size="sm" type="button" onClick={() => navigator.clipboard.writeText(codes.join("\n"))}>
              <Copy className="size-3.5" /> Copy
            </Button>
            <Button size="sm" type="button" onClick={download}>
              <Download className="size-3.5" /> Download .txt
            </Button>
          </div>
          <label className="flex items-center gap-2.5 text-[14px] text-ink-2">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="size-4 accent-[#13294B]" />
            I&apos;ve saved these codes somewhere safe
          </label>
          <Button tone="primary" size="lg" className="w-full" disabled={!saved} onClick={enterApp}>
            Continue to SRAS
          </Button>
        </div>
      )}
    </div>
    </DemoCodeCtx.Provider>
  );
}

function StepNo({ n }: { n: number }) {
  return <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-semibold text-white">{n}</span>;
}

function BackLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="-ml-1 flex items-center gap-1 text-[13px] font-medium text-ink-3 hover:text-ink">
      <ArrowLeft className="size-3.5" /> Different account
    </button>
  );
}
