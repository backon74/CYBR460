import "server-only";
import { SCHEMA_SQL } from "./schema";

/**
 * Data-access layer. Every statement is parameterised ($1, $2 ...) — there is no string-built SQL
 * anywhere in the code base (SR06, CERT IDS00-J). Production uses Neon Postgres over TLS;
 * local development and the automated tests use PGlite (embedded Postgres), so the same SQL,
 * triggers and constraints are exercised in both.
 */
export type Row = Record<string, unknown>;
export interface Q {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
}
interface Driver extends Q {
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>;
  kind: "neon" | "pglite";
}

declare global {
  var __atriumDb: Promise<Driver> | undefined;
  var __atriumSchemaReady: Promise<void> | undefined;
}

async function neonDriver(url: string): Promise<Driver> {
  const { Pool, neonConfig } = await import("@neondatabase/serverless");
  const ws = (await import("ws")).default;
  neonConfig.webSocketConstructor = ws;
  const pool = new Pool({ connectionString: url, max: 5 });
  return {
    kind: "neon",
    async query<T>(text: string, params: unknown[] = []) {
      const r = await pool.query(text, params);
      return r.rows as T[];
    },
    async tx<T>(fn: (q: Q) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const out = await fn({
          async query<R>(text: string, params: unknown[] = []) {
            return (await client.query(text, params)).rows as R[];
          },
        });
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
  };
}

async function pgliteDriver(): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? (process.env.VERCEL ? "/tmp/atrium-pglite" : "./.data/pglite");
  if (dir !== "memory") (await import("node:fs")).mkdirSync(dir, { recursive: true });
  const db = dir === "memory" ? new PGlite() : new PGlite(dir);
  await db.waitReady;
  // PGlite is single-connection: serialise transactions so concurrent callers queue like real sessions.
  let chain: Promise<unknown> = Promise.resolve();
  const run = <T>(fn: () => Promise<T>) => {
    const p = chain.then(fn, fn);
    chain = p.catch(() => undefined);
    return p;
  };
  return {
    kind: "pglite",
    query: <T>(text: string, params: unknown[] = []) => run(async () => (await db.query(text, params)).rows as T[]),
    tx: <T>(fn: (q: Q) => Promise<T>) =>
      run(() =>
        db.transaction(async (t) =>
          fn({ query: async <R>(text: string, params: unknown[] = []) => (await t.query(text, params)).rows as R[] }),
        ),
      ),
  };
}

export function driver(): Promise<Driver> {
  if (!globalThis.__atriumDb) {
    const url = process.env.DATABASE_URL;
    globalThis.__atriumDb = url ? neonDriver(url) : pgliteDriver();
  }
  return globalThis.__atriumDb;
}

/** Ensures the schema exists (idempotent). Production also runs it at build time via scripts/setup-db.ts. */
export async function ready(): Promise<Driver> {
  const d = await driver();
  if (!globalThis.__atriumSchemaReady) {
    globalThis.__atriumSchemaReady = (async () => {
      const rows = await d.query<{ ok: boolean }>("SELECT to_regclass('audit.events') IS NOT NULL AS ok");
      if (!rows[0]?.ok) await applySchema(d);
    })();
  }
  await globalThis.__atriumSchemaReady;
  return d;
}

export async function applySchema(d: Driver) {
  for (const stmt of SCHEMA_SQL) await d.query(stmt);
}

export const db = {
  async query<T = Row>(text: string, params: unknown[] = []) {
    return (await ready()).query<T>(text, params);
  },
  async tx<T>(fn: (q: Q) => Promise<T>) {
    return (await ready()).tx(fn);
  },
};
