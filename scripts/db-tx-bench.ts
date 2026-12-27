import { config } from "dotenv";
import { sql } from "drizzle-orm";
import { withTransaction } from "../src/server/db";

config({ path: ".env.local" });

type Measurement = { label: string; ms: number; error?: string; timeout?: boolean };

async function measure(label: string): Promise<Measurement> {
  const start = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      withTransaction(async (tx) => {
        await tx.execute(sql`select 1`);
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("20s timeout")), 20_000);
      }),
    ]);
    return { label, ms: performance.now() - start };
  } catch (error) {
    const ms = performance.now() - start;
    const message = error instanceof Error ? error.message : String(error);
    return { label, ms, error: message, timeout: message === "20s timeout" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function report(title: string, measurements: Measurement[]) {
  const sorted = measurements.map((m) => m.ms).sort((a, b) => a - b);
  const percentile = (p: number) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? 0;
  const errors = measurements.filter((m) => m.error);
  console.log(`\n${title}`);
  for (const m of measurements) {
    console.log(`${m.label}: ${m.ms.toFixed(0)} ms${m.error ? ` ERROR${m.timeout ? " TIMEOUT" : ""} ${m.error}` : ""}`);
  }
  console.log(
    `summary: n=${measurements.length} min=${(sorted[0] ?? 0).toFixed(0)} ms p50=${percentile(0.5).toFixed(0)} ms p95=${percentile(0.95).toFixed(0)} ms max=${(sorted.at(-1) ?? 0).toFixed(0)} ms errors=${errors.length} timeouts=${errors.filter((e) => e.timeout).length}`,
  );
}

async function main() {
  const sequential: Measurement[] = [];
  for (let i = 1; i <= 30; i++) sequential.push(await measure(`seq-${i}`));
  report("Sequential transactions", sequential);

  const concurrent = await Promise.all(
    Array.from({ length: 10 }, (_, i) => measure(`concurrent-${i + 1}`)),
  );
  report("Concurrent transactions", concurrent);
}

main().catch((error) => {
  console.error("Benchmark failed:", error);
  process.exitCode = 1;
});
