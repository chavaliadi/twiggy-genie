import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import { drizzle as drizzleHttp, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import {
  drizzle as drizzleServerless,
  type NeonDatabase,
} from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from "drizzle-orm/pg-core";
import type { NeonQueryResultHKT } from "drizzle-orm/neon-serverless/session";
import ws from "ws";
import * as schema from "./schema";

if (typeof globalThis.WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

export type Db = NeonHttpDatabase<typeof schema>;
export type Tx = PgTransaction<
  NeonQueryResultHKT,
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;
// Shared query-builder surface satisfied by both the HTTP db and a WebSocket transaction client.
export type DbExecutor = Pick<
  PgDatabase<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>,
  "select" | "insert" | "update" | "delete"
>;

let httpDb: Db | undefined;

function getConnectionString(): string {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }
  return connectionString;
}

function getDb(): Db {
  if (!httpDb) {
    // Stateless HTTP driver: each query is an HTTPS fetch, so frozen serverless
    // functions on Vercel never resume with a dead WebSocket socket.
    const sql = neon(getConnectionString());
    httpDb = drizzleHttp({ client: sql, schema });
  }
  return httpDb;
}

// Lazy proxy prevents pure unit tests and builds from crashing at import time without DATABASE_URL.
export const db: Db = new Proxy({} as Db, {
  get(_target, prop) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

/**
 * Runs an interactive transaction over a short-lived WebSocket Pool created
 * and closed within this call, per Neon serverless guidance.
 */
export async function withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const pool = new Pool({
    connectionString: getConnectionString(),
    connectionTimeoutMillis: 10_000,
  });
  const txDb: NeonDatabase<typeof schema> = drizzleServerless({ client: pool, schema });
  try {
    return await txDb.transaction(fn);
  } finally {
    await pool.end();
  }
}
