import { neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import ws from "ws";
import * as schema from "./schema";

// WebSocket Pool is required so place_order can run inside a real DB transaction.
if (typeof globalThis.WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

const globalForDb = globalThis as unknown as {
  neonPool?: Pool;
  drizzleDb?: NeonDatabase<typeof schema>;
};

export type Db = NeonDatabase<typeof schema>;

function getDb(): Db {
  if (!globalForDb.drizzleDb) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not set");
    }
    globalForDb.neonPool = new Pool({ connectionString });
    globalForDb.drizzleDb = drizzle({ client: globalForDb.neonPool, schema });
  }
  return globalForDb.drizzleDb;
}

// Lazy proxy prevents pure unit tests and builds from crashing at import time without DATABASE_URL.
export const db: Db = new Proxy({} as Db, {
  get(_target, prop) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

export async function closeDb(): Promise<void> {
  if (globalForDb.neonPool) {
    await globalForDb.neonPool.end();
    globalForDb.neonPool = undefined;
    globalForDb.drizzleDb = undefined;
  }
}
