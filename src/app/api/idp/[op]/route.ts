import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import * as idp from "@/server/idp";
import { activeFault, clearFault, setFault } from "@/server/faults";
import { Username, SubjectId, TotpCode, RecoveryCode } from "@/server/validation";

/**
 * HTTP surface of the simulated identity provider. Every operation except the public JWKS requires
 * the gateway's client secret; the failure-mode control endpoint requires a separate control secret.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 15;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function secretOk(req: Request, header: string, expected: string) {
  const got = Buffer.from(req.headers.get(header) ?? "");
  const exp = Buffer.from(expected);
  return got.length === exp.length && timingSafeEqual(got, exp);
}

const Ops = {
  authenticate: z.strictObject({ username: Username, password: z.string().min(1).max(128) }),
  "enroll-start": z.strictObject({ mfa_token: z.string().max(4096) }),
  "enroll-confirm": z.strictObject({ mfa_token: z.string().max(4096), code: TotpCode }),
  verify: z.strictObject({ mfa_token: z.string().max(4096), code: z.union([TotpCode, RecoveryCode]) }),
  stepup: z.strictObject({ subject: SubjectId, code: TotpCode, purpose: z.string().regex(/^[a-z.:-]{3,40}$/) }),
  "reset-mfa": z.strictObject({ subject: SubjectId }),
  directory: z.strictObject({}),
} as const;
type Op = keyof typeof Ops;
const TOKEN_ISSUING = new Set<Op>(["authenticate", "enroll-confirm", "verify", "stepup", "enroll-start"]);

export async function GET(_req: Request, { params }: { params: Promise<{ op: string }> }) {
  const { op } = await params;
  if (op !== "jwks") return json({ error: "not_found" }, 404);
  return new Response(JSON.stringify(await idp.jwks()), {
    headers: { "content-type": "application/json", "cache-control": "public, max-age=300" },
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ op: string }> }) {
  const { op } = await params;

  if (op === "control") {
    if (!secretOk(req, "x-idp-control", idp.idpControlSecret())) return json({ error: "unauthorized" }, 401);
    const body = z.strictObject({ mode: z.enum(["outage", "timeout", "malformed", "forged", "off"]), by: z.string().max(40) }).safeParse(await req.json().catch(() => null));
    if (!body.success) return json({ error: "invalid_request" }, 400);
    if (body.data.mode === "off") await clearFault("idp");
    else await setFault("idp", body.data.mode, body.data.by);
    return json({ ok: true, mode: body.data.mode });
  }

  if (!(op in Ops)) return json({ error: "not_found" }, 404);
  if (!secretOk(req, "x-idp-client", idp.idpClientSecret())) return json({ error: "invalid_client" }, 401);

  const fault = TOKEN_ISSUING.has(op as Op) ? await activeFault("idp") : null;
  if (fault === "outage") return new Response("<html><body>503 Service Unavailable</body></html>", { status: 503, headers: { "content-type": "text/html" } });
  if (fault === "timeout") {
    await new Promise((r) => setTimeout(r, 8000));
    return json({ error: "late" }, 504);
  }
  if (fault === "malformed") return new Response('{"status":"ok","session_token":', { status: 200, headers: { "content-type": "application/json" } });

  const parsed = Ops[op as Op].safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "invalid_request" }, 400);
  const b = parsed.data as Record<string, string>;
  try {
    switch (op as Op) {
      case "authenticate": return json(await idp.authenticate(b.username, b.password));
      case "enroll-start": return json(await idp.enrollStart(b.mfa_token));
      case "enroll-confirm": return json(await idp.enrollConfirm(b.mfa_token, b.code));
      case "verify": return json(await idp.verifyMfa(b.mfa_token, b.code));
      case "stepup": return json(await idp.stepUp(b.subject, b.code, b.purpose));
      case "reset-mfa": return json({ ok: await idp.resetMfa(b.subject) });
      case "directory": return json({ accounts: await idp.directory() });
    }
  } catch {
    return json({ status: "invalid" }, 400);
  }
}
