import { neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import ws from "ws";
import * as schema from "./schema";

// WebSocket Pool is required so place_order can run inside a real DB transaction.
if (typeof globalThis.WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

const globalForDb = globalThis as unknown as {
  neonPool?: Pool;
};

function getPool(): Pool {
  if (!globalForDb.neonPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not set");
    }
    globalForDb.neonPool = new Pool({ connectionString });
  }
  return globalForDb.neonPool;
}

export const db = drizzle({ client: getPool(), schema });
export type Db = typeof db;

export async function closeDb(): Promise<void> {
  if (globalForDb.neonPool) {
    await globalForDb.neonPool.end();
    globalForDb.neonPool = undefined;
  }
}
