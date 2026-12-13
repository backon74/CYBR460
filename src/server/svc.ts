import "server-only";
import { SignJWT, jwtVerify, decodeJwt } from "jose";
import { deriveKey, SERVICE_TOKEN_TTL_S } from "./config";

/**
 * Service-to-service authentication (SR10, T08, pattern: zero-trust between components).
 * Each caller has its own HS256 key (HKDF label "svc:<caller>"); tokens live 60 s and name
 * exactly one receiver. Receivers keep an allow-list of callers, so a component that is
 * not on the list cannot call it even with a validly signed token.
 */
export type ServiceName = "gateway" | "records" | "correction" | "authz" | "audit" | "identity" | "ops";

const ALLOWED_CALLERS: Record<ServiceName, ServiceName[]> = {
  gateway: [],
  records: ["gateway", "correction"],
  correction: ["gateway"],
  authz: ["gateway", "records", "correction"],
  audit: ["gateway", "records", "correction", "authz", "identity", "ops"],
  identity: ["gateway"],
  ops: ["gateway"],
};

export class ServiceAuthError extends Error {
  constructor(public reason: string) {
    super(`service call rejected: ${reason}`);
  }
}

export async function mintServiceToken(caller: ServiceName, receiver: ServiceName): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256", typ: "svc+jwt" })
    .setIssuer(caller)
    .setAudience(receiver)
    .setIssuedAt()
    .setExpirationTime(`${SERVICE_TOKEN_TTL_S}s`)
    .sign(deriveKey(`svc:${caller}`));
}

export async function acceptServiceToken(token: string | undefined, receiver: ServiceName): Promise<ServiceName> {
  if (!token) throw new ServiceAuthError("missing_service_token");
  let claimedCaller: string | undefined;
  try {
    claimedCaller = decodeJwt(token).iss;
  } catch {
    throw new ServiceAuthError("malformed_service_token");
  }
  const caller = claimedCaller as ServiceName;
  if (!caller || !ALLOWED_CALLERS[receiver]?.includes(caller)) throw new ServiceAuthError("caller_not_allowed");
  try {
    await jwtVerify(token, deriveKey(`svc:${caller}`), {
      algorithms: ["HS256"],
      issuer: caller,
      audience: receiver,
      maxTokenAge: `${SERVICE_TOKEN_TTL_S}s`,
    });
  } catch {
    throw new ServiceAuthError("invalid_service_token");
  }
  return caller;
}

/** Context passed on every internal call: who is acting, for which request, with which service token. */
export interface Ctx {
  svc: string;
  requestId: string;
  actor: { id: string; roles: string[]; name?: string };
  ip?: string;
}

export async function forward(ctx: Ctx, from: ServiceName, to: ServiceName): Promise<Ctx> {
  return { ...ctx, svc: await mintServiceToken(from, to) };
}
