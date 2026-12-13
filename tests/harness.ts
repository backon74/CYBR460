/**
 * Test harness: runs the real Next.js route handlers in-process. next/headers is replaced by a
 * per-request cookie store, and fetch() calls to the IdP base URL are dispatched to the IdP route
 * handlers (honouring AbortSignal, so the gateway's 3 s timeout is real).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { vi } from "vitest";
import { hotp, base32Decode, currentStep } from "@/server/totp";

type CookieOpts = { httpOnly?: boolean; secure?: boolean; sameSite?: string; path?: string; maxAge?: number };
interface Store { jar: Map<string, string>; set: Map<string, { value: string; opts: CookieOpts } | null> }
export const als = new AsyncLocalStorage<Store>();

vi.mock("next/headers", () => ({
  cookies: async () => {
    const s = als.getStore();
    if (!s) throw new Error("cookies() outside request");
    return {
      get: (k: string) => (s.jar.has(k) ? { name: k, value: s.jar.get(k)! } : undefined),
      set: (k: string, v: string, opts: CookieOpts) => { s.jar.set(k, v); s.set.set(k, { value: v, opts }); },
      delete: (k: string) => { s.jar.delete(k); s.set.set(k, null); },
      has: (k: string) => s.jar.has(k),
    };
  },
}));

/* ------------------------------ clock control for TOTP ------------------------------ */
let offset = 0;
const realNow = Date.now.bind(Date);
vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
export const advance = (ms: number) => { offset += ms; };

/* ------------------------------ routing ------------------------------ */
type Mod = Record<string, (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>>;
const ROUTES: [RegExp, () => Promise<unknown>, string[]][] = [
  [/^\/api\/idp\/([^/]+)$/, () => import("@/app/api/idp/[op]/route"), ["op"]],
  [/^\/api\/auth\/login$/, () => import("@/app/api/auth/login/route"), []],
  [/^\/api\/auth\/mfa$/, () => import("@/app/api/auth/mfa/route"), []],
  [/^\/api\/auth\/mfa\/enroll$/, () => import("@/app/api/auth/mfa/enroll/route"), []],
  [/^\/api\/auth\/logout$/, () => import("@/app/api/auth/logout/route"), []],
  [/^\/api\/me$/, () => import("@/app/api/me/route"), []],
  [/^\/api\/avatars\/([^/]+)$/, () => import("@/app/api/avatars/[id]/route"), ["id"]],
  [/^\/api\/students\/([^/]+)\/record$/, () => import("@/app/api/students/[id]/record/route"), ["id"]],
  [/^\/api\/students\/([^/]+)\/notes$/, () => import("@/app/api/students/[id]/notes/route"), ["id"]],
  [/^\/api\/advisees$/, () => import("@/app/api/advisees/route"), []],
  [/^\/api\/advising$/, () => import("@/app/api/advising/route"), []],
  [/^\/api\/advising\/([^/]+)\/respond$/, () => import("@/app/api/advising/[id]/respond/route"), ["id"]],
  [/^\/api\/corrections$/, () => import("@/app/api/corrections/route"), []],
  [/^\/api\/corrections\/mine$/, () => import("@/app/api/corrections/mine/route"), []],
  [/^\/api\/corrections\/queue$/, () => import("@/app/api/corrections/queue/route"), []],
  [/^\/api\/corrections\/([^/]+)\/decision$/, () => import("@/app/api/corrections/[id]/decision/route"), ["id"]],
  [/^\/api\/assignments$/, () => import("@/app/api/assignments/route"), []],
  [/^\/api\/audit\/events$/, () => import("@/app/api/audit/events/route"), []],
  [/^\/api\/audit\/verify$/, () => import("@/app/api/audit/verify/route"), []],
  [/^\/api\/audit\/integrity$/, () => import("@/app/api/audit/integrity/route"), []],
  [/^\/api\/audit\/alerts$/, () => import("@/app/api/audit/alerts/route"), []],
  [/^\/api\/audit\/hunt$/, () => import("@/app/api/audit/hunt/route"), []],
  [/^\/api\/audit\/stats$/, () => import("@/app/api/audit/stats/route"), []],
  [/^\/api\/ops\/faults$/, () => import("@/app/api/ops/faults/route"), []],
  [/^\/api\/users$/, () => import("@/app/api/users/route"), []],
  [/^\/api\/users\/([^/]+)\/mfa-reset$/, () => import("@/app/api/users/[id]/mfa-reset/route"), ["id"]],
];

export async function dispatch(req: Request, store: Store = { jar: new Map(), set: new Map() }): Promise<Response> {
  const url = new URL(req.url);
  for (const [re, load, names] of ROUTES) {
    const m = url.pathname.match(re);
    if (!m) continue;
    const mod = (await load()) as Mod;
    const h = mod[req.method];
    if (!h) return new Response(null, { status: 405 });
    const params = Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
    return als.run(store, () => h(req, { params: Promise.resolve(params) }));
  }
  return new Response(null, { status: 404 });
}

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith("http://idp.test")) return realFetch(input, init);
  const signal = init?.signal;
  const work = dispatch(new Request(url, { ...init, signal: undefined }));
  if (!signal) return work;
  return Promise.race([
    work,
    new Promise<Response>((_, rej) => {
      if (signal.aborted) rej(signal.reason);
      signal.addEventListener("abort", () => rej(signal.reason));
    }),
  ]);
}) as typeof fetch;

/* ------------------------------ test client ------------------------------ */
export const BASE = "http://atrium.test";
export const PW = "Test-Password-460!";
const lastStep = new Map<string, bigint>();
export const secrets = new Map<string, string>();

export function codeFor(username: string) {
  const secret = secrets.get(username)!;
  const last = lastStep.get(username) ?? -1n;
  const step = currentStep() - 1n > last ? currentStep() - 1n : last + 1n;
  while (step > currentStep() + 1n) advance(30_000);
  lastStep.set(username, step);
  return hotp(base32Decode(secret), step);
}

export class TC {
  jar = new Map<string, string>();
  lastSet = new Map<string, { value: string; opts: CookieOpts } | null>();
  constructor(public ip = "203.0.113.10") {}
  async req(path: string, opts: { method?: string; body?: unknown; raw?: string; csrf?: boolean; headers?: Record<string, string> } = {}) {
    const method = opts.method ?? (opts.body !== undefined || opts.raw !== undefined ? "POST" : "GET");
    const headers: Record<string, string> = { "x-forwarded-for": this.ip, ...(opts.headers ?? {}) };
    if (method !== "GET" && opts.csrf !== false) headers["x-requested-with"] = "atrium-ui";
    if (opts.body !== undefined || opts.raw !== undefined) headers["content-type"] = "application/json";
    const body = opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined);
    if (body) headers["content-length"] = String(Buffer.byteLength(body));
    const store: Store = { jar: new Map(this.jar), set: new Map() };
    const res = await dispatch(new Request(BASE + path, { method, headers, body }), store);
    this.jar = store.jar;
    this.lastSet = store.set;
    const text = await res.text();
    let json: Record<string, unknown> & { [k: string]: any } = {};
    try { json = JSON.parse(text); } catch { /* non-JSON */ }
    return { status: res.status, json, text, headers: res.headers };
  }
  async login(username: string) {
    const r = await this.req("/api/auth/login", { body: { username, password: PW } });
    if (r.status !== 200) return r;
    if (r.json.next === "enroll") {
      const e = await this.req("/api/auth/mfa/enroll");
      secrets.set(username, String(e.json.secret).replace(/\s/g, ""));
      const c = await this.req("/api/auth/mfa/enroll", { body: { code: codeFor(username) } });
      (this as any).recovery = c.json.recoveryCodes;
      return c;
    }
    return this.req("/api/auth/mfa", { body: { code: codeFor(username) } });
  }
}
