/**
 * Gateway route table (PR2 section 5.5): every API route is declared here once, with the roles
 * allowed to reach it. The handler wrapper only accepts keys from this table, so a route without
 * a rule cannot be written. The PDP then repeats the decision with object-level rules.
 */
export type Role = "student" | "advisor" | "registrar" | "auditor";
type Rule = { roles: Role[] | "public" | "any" };

export const ROUTES = {
  "auth.login": { roles: "public" },
  "auth.mfa.verify": { roles: "public" },
  "auth.mfa.enroll": { roles: "public" },
  "auth.logout": { roles: "any" },
  "me": { roles: "any" },
  "notifications": { roles: "any" },
  "record.read": { roles: ["student", "advisor", "registrar"] },
  "advisees.list": { roles: ["advisor"] },
  "notes.list": { roles: ["advisor"] },
  "notes.create": { roles: ["advisor"] },
  "advising.list": { roles: ["student", "advisor"] },
  "advising.create": { roles: ["student"] },
  "advising.respond": { roles: ["advisor"] },
  "corrections.submit": { roles: ["advisor"] },
  "corrections.mine": { roles: ["advisor"] },
  "corrections.queue": { roles: ["registrar"] },
  "corrections.decide": { roles: ["registrar"] },
  "assignments.list": { roles: ["registrar"] },
  "assignments.set": { roles: ["registrar"] },
  "audit.events": { roles: ["auditor"] },
  "audit.verify": { roles: ["auditor"] },
  "audit.integrity": { roles: ["auditor"] },
  "audit.alerts": { roles: ["auditor"] },
  "audit.alert.update": { roles: ["auditor"] },
  "audit.hunt": { roles: ["auditor"] },
  "audit.stats": { roles: ["auditor"] },
  "ops.faults": { roles: ["auditor"] },
  "users.list": { roles: ["auditor"] },
  "users.mfa.reset": { roles: ["auditor"] },
} as const satisfies Record<string, Rule>;

export type RouteKey = keyof typeof ROUTES;
