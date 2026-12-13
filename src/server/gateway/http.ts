import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { z, ZodError } from "zod";
import { ROUTES, type RouteKey } from "./routes";
import { checkToken, type Session } from "./session";
import { SESSION_COOKIE, CSRF_HEADER_VALUE } from "../config";
import { AppError } from "../errors";
import { emitSoft } from "../audit";
import { mintServiceToken, ServiceAuthError, type Ctx, type ServiceName } from "../svc";
import { IdpUnavailableError } from "./idpClient";

/**
 * The gateway wrapper (single entry point pattern, complete mediation). For every API request it:
 * assigns a request ID, enforces a body-size limit, checks CSRF on writes, verifies the session token
 * (signature, issuer, audience, lifetime, MFA, revocation), checks the route's role rule, and turns
 * every error into a generic JSON body — no stack traces, no echo of the input (SR05, SR06).
 */
const MAX_BODY = 16 * 1024;

export interface Gw {
  req: Request;
  requestId: string;
  ip: string;
  session: Session | null;
  params: Record<string, string>;
  /** Context for calling an internal service, carrying a fresh service token minted by the gateway. */
  to(service: ServiceName): Promise<Ctx>;
  body<T extends z.ZodTypeAny>(schema: T): Promise<z.infer<T>>;
}

export const anonymous = { id: "anonymous", roles: [] as string[] };

export function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64) || "local";
}

export function jsonResponse(body: unknown, status = 200, requestId?: string, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(requestId ? { "x-request-id": requestId } : {}),
      ...extra,
    },
  });
}

export function errorResponse(e: unknown, requestId: string) {
  if (e instanceof AppError) return jsonResponse({ error: e.code, message: e.publicMessage, requestId }, e.status, requestId);
  if (e instanceof ZodError)
    return jsonResponse(
      {
        error: "invalid_input",
        message: "Some fields are missing or not in the expected format.",
        fields: [...new Set(e.issues.map((i) => i.path.join(".") || "body"))].slice(0, 10),
        requestId,
      },
      422,
      requestId,
    );
  if (e instanceof IdpUnavailableError)
    return jsonResponse({ error: "identity_unavailable", message: "Sign-in is temporarily unavailable. No session was created. Try again in a few minutes.", requestId }, 503, requestId);
  if (e instanceof ServiceAuthError) {
    console.error(`[gateway] ${requestId} internal service call rejected: ${e.reason}`);
    return jsonResponse({ error: "service_unavailable", message: "This service is temporarily unavailable. Nothing was changed.", requestId }, 503, requestId);
  }
  console.error(`[gateway] ${requestId} unhandled:`, (e as Error)?.message);
  return jsonResponse({ error: "internal", message: "Something went wrong on our side. Nothing was changed.", requestId }, 500, requestId);
}

type Handler = (g: Gw) => Promise<Response | unknown>;
type RouteCtx = { params: Promise<Record<string, string>> };

export function gateway(key: RouteKey, fn: Handler) {
  const rule = ROUTES[key];
  return async (req: Request, rc?: RouteCtx): Promise<Response> => {
    const requestId = randomUUID();
    const ip = clientIp(req);
    const params = (await rc?.params) ?? {};
    let session: Session | null = null;
    const mk = (s: Session | null) => async (service: ServiceName): Promise<Ctx> => ({
      svc: await mintServiceToken("gateway", service),
      requestId,
      ip,
      actor: s ? { id: s.sub, roles: s.roles, name: s.name } : anonymous,
    });
    try {
      const write = req.method !== "GET" && req.method !== "HEAD";
      if (write) {
        // CSRF defence: custom header (cannot be sent cross-site without a CORS preflight we never allow) plus Origin check.
        const origin = req.headers.get("origin");
        if (req.headers.get("x-requested-with") !== CSRF_HEADER_VALUE || (origin && origin !== new URL(req.url).origin))
          throw new AppError(403, "csrf_rejected", "This request was blocked because it did not come from the Atrium app.");
        const len = Number(req.headers.get("content-length") ?? 0);
        if (len > MAX_BODY) throw new AppError(413, "too_large", "The request is too large.");
      }

      if (rule.roles !== "public") {
        const c = await cookies();
        const r = await checkToken(c.get(SESSION_COOKIE)?.value ?? undefined);
        if (!r.ok) {
          await emitSoft(await mk(null)("audit"), { action: "auth.token_rejected", outcome: "denied", target: key, details: { reason: r.reason } });
          throw new AppError(401, "unauthenticated", "Your session has ended. Sign in again to continue.");
        }
        session = r.session;
        if (Array.isArray(rule.roles) && !rule.roles.some((role) => session!.roles.includes(role))) {
          await emitSoft(await mk(session)("audit"), { action: "authz.denied", outcome: "denied", target: key, details: { layer: "gateway", reason: "role" } });
          throw new AppError(403, "forbidden", "You don't have access to this. If you think you should, contact the registrar.");
        }
      }

      let bodyCache: unknown;
      const g: Gw = {
        req,
        requestId,
        ip,
        session,
        params,
        to: mk(session),
        async body(schema) {
          if (bodyCache === undefined) {
            const text = await req.text();
            if (text.length > MAX_BODY) throw new AppError(413, "too_large", "The request is too large.");
            try {
              bodyCache = JSON.parse(text);
            } catch {
              throw new AppError(422, "invalid_json", "The request body is not valid JSON.");
            }
          }
          return schema.parse(bodyCache);
        },
      };
      const out = await fn(g);
      return out instanceof Response ? out : jsonResponse(out ?? { ok: true }, 200, requestId);
    } catch (e) {
      return errorResponse(e, requestId);
    }
  };
}
