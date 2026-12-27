import { appendFileSync, readFileSync } from "node:fs";

export type EvalStatus = "passed" | "failed" | "infra_error" | "rate_limited";

export interface EvalCheck {
  name: string;
  pass: boolean | "n/a";
  detail: string;
}

export interface EvalRecord {
  id: string | number;
  category: string;
  text: string;
  status: EvalStatus;
  success: boolean;
  checks?: EvalCheck[];
  violations?: string[];
  toolCalls?: number;
  ms?: number;
  turnMs?: number[];
  inputTokens?: number;
  outputTokens?: number;
  base_url?: string;
  input_price_per_m?: number;
  output_price_per_m?: number;
  model?: string;
  transcript?: Array<{
    attempt: number;
    user: string;
    assistant: string;
    tools: unknown[];
  }>;
  error?: string;
}

export interface EvalRunEvent {
  type: "run_event";
  event: "started" | "stopped" | "completed";
  when: string;
  detail?: string;
  intent_id?: string | number;
}

export type EvalJournalEntry = EvalRecord | EvalRunEvent;

export interface EvalSummary {
  run_id: string;
  run_status: EvalRunEvent["event"] | "unknown";
  run_note: string | null;
  when: string;
  base_url: string;
  model: string;
  intents: number;
  judged: number;
  passed: number;
  failed: number;
  infra_error: number;
  rate_limited: number;
  task_success_pct: number;
  passed_pct_total: number;
  constraint_violations: number | null;
  avg_tool_calls: number | null;
  latency_ms_per_turn: { p50: number; p95: number } | null;
  tokens: { input: number; output: number } | null;
  est_cost_usd: number | null;
  pricing_note: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isEvalRecord(value: unknown): value is EvalRecord {
  return (
    isObject(value) &&
    (typeof value.id === "string" || typeof value.id === "number") &&
    typeof value.text === "string" &&
    (value.status === "passed" ||
      value.status === "failed" ||
      value.status === "infra_error" ||
      value.status === "rate_limited")
  );
}

export function isEvalRunEvent(value: unknown): value is EvalRunEvent {
  return (
    isObject(value) &&
    value.type === "run_event" &&
    (value.event === "started" || value.event === "stopped" || value.event === "completed") &&
    typeof value.when === "string"
  );
}

export function appendEvalRecord(path: string, record: EvalRecord): void {
  appendFileSync(path, `${JSON.stringify(record)}\n`, { encoding: "utf8", flag: "a" });
}

export function appendEvalEvent(path: string, event: EvalRunEvent): void {
  appendFileSync(path, `${JSON.stringify(event)}\n`, { encoding: "utf8", flag: "a" });
}

export function readEvalJournal(path: string): EvalJournalEntry[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .flatMap((line, index) => {
      if (!line.trim()) return [];
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch (error) {
        throw new Error(`Invalid JSONL at line ${index + 1}: ${String(error)}`);
      }
      if (!isEvalRecord(parsed) && !isEvalRunEvent(parsed)) {
        throw new Error(`Invalid eval record at line ${index + 1}`);
      }
      return [parsed];
    });
}

function errorDetails(error: unknown): { text: string; statuses: number[] } {
  const messages: string[] = [];
  const statuses: number[] = [];
  const visited = new Set<object>();

  function visit(value: unknown, depth: number): void {
    if (depth > 6) return;
    if (typeof value === "string") {
      messages.push(value);
      return;
    }
    if (!isObject(value) || visited.has(value)) return;
    visited.add(value);

    for (const key of ["name", "message", "code"]) {
      const field = value[key];
      if (typeof field === "string") messages.push(field);
    }
    for (const key of ["status", "statusCode"]) {
      const field = value[key];
      if (typeof field === "number") statuses.push(field);
    }
    for (const key of ["cause", "error", "response"]) visit(value[key], depth + 1);
  }

  visit(error, 0);
  return { text: messages.join(" "), statuses };
}

export function isDailyTokenLimitError(error: unknown): boolean {
  const text = errorDetails(error).text;
  return /\b(?:TPD|RPD)\b|(?:tokens?|requests?)\s+(?:per|\/)\s+day|daily\s+(?:token|request)\s+limit/i.test(
    text,
  );
}

export function isGroqMinuteLimitError(error: unknown): boolean {
  return /\b(?:tokens?|requests?)\s+per\s+minute\b/i.test(errorDetails(error).text);
}

export function groqMinuteRetryDelayMs(error: unknown): number {
  const text = errorDetails(error).text;
  const seconds = text.match(/please\s+try\s+again\s+in\s+(\d+(?:\.\d+)?)\s*s\b/i)?.[1];
  return seconds ? Math.ceil(Number(seconds) * 1000) + 2000 : 2000;
}

export async function withGroqMinuteLimitRetry<T>(
  operation: () => Promise<T>,
  wait: (milliseconds: number) => Promise<void>,
  maxRetries = 6,
): Promise<T> {
  for (let retry = 0; ; retry++) {
    try {
      return await operation();
    } catch (error) {
      if (isDailyTokenLimitError(error) || !isGroqMinuteLimitError(error) || retry >= maxRetries) {
        throw error;
      }
      await wait(groqMinuteRetryDelayMs(error));
    }
  }
}

export function isInfrastructureError(error: unknown): boolean {
  if (isDailyTokenLimitError(error) || isGroqMinuteLimitError(error)) return false;
  const { text, statuses } = errorDetails(error);
  return (
    statuses.some((status) => status === 429 || status >= 500) ||
    /\b429\b|\b5\d\d\b|-32001|fetch failed|ETIMEDOUT|ECONNRESET|EPIPE|EAI_AGAIN|ENOTFOUND|socket.{0,30}(?:closed|hang up)|TEMPORARY_UNAVAILABLE|temporarily_unavailable|connection terminated|connection timeout|network error|timed out/i.test(
      text,
    )
  );
}

export async function withOneInfrastructureRetry<T>(
  operation: (attempt: number) => Promise<T>,
  wait: (milliseconds: number) => Promise<void>,
  delayMs = 15_000,
): Promise<T> {
  try {
    return await operation(1);
  } catch (error) {
    if (isDailyTokenLimitError(error) || !isInfrastructureError(error)) throw error;
    await wait(delayMs);
    return operation(2);
  }
}

function percentile(values: number[], percentileValue: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((percentileValue / 100) * sorted.length))];
}

function round(value: number, places: number): number {
  const multiplier = 10 ** places;
  return Math.round(value * multiplier) / multiplier;
}

export function summarizeEval(
  runId: string,
  baseUrl: string,
  results: EvalRecord[],
  inputPricePerMillion: number,
  outputPricePerMillion: number,
  events: EvalRunEvent[] = [],
): EvalSummary {
  const passed = results.filter((result) => result.status === "passed").length;
  const failed = results.filter((result) => result.status === "failed").length;
  const infraError = results.filter((result) => result.status === "infra_error").length;
  const rateLimited = results.filter((result) => result.status === "rate_limited").length;
  const judged = passed + failed;
  const measured = results.filter((result) => result.status === "passed" || result.status === "failed");
  const hasCompleteViolations = measured.length > 0 && measured.every((result) => result.violations !== undefined);
  const hasCompleteToolCounts = measured.every((result) => result.toolCalls !== undefined);
  const hasCompleteTokens = results.length > 0 && results.every(
    (result) => result.inputTokens !== undefined && result.outputTokens !== undefined,
  );
  const hasPricing = inputPricePerMillion > 0 || outputPricePerMillion > 0;
  const turnMs = measured.flatMap((result) => result.turnMs ?? []);
  const inputTokens = hasCompleteTokens
    ? results.reduce((total, result) => total + (result.inputTokens ?? 0), 0)
    : null;
  const outputTokens = hasCompleteTokens
    ? results.reduce((total, result) => total + (result.outputTokens ?? 0), 0)
    : null;
  const cost =
    inputTokens !== null && outputTokens !== null && hasPricing
      ? round((inputTokens / 1e6) * inputPricePerMillion + (outputTokens / 1e6) * outputPricePerMillion, 4)
      : null;
  const latestEvent = events.at(-1);

  return {
    run_id: runId,
    run_status: latestEvent?.event ?? "unknown",
    run_note: latestEvent?.detail ?? null,
    when: new Date().toISOString(),
    base_url: baseUrl,
    model: results.find((result) => result.model)?.model ?? "",
    intents: results.length,
    judged,
    passed,
    failed,
    infra_error: infraError,
    rate_limited: rateLimited,
    task_success_pct: judged ? round((passed / judged) * 100, 1) : 0,
    passed_pct_total: results.length ? round((passed / results.length) * 100, 1) : 0,
    constraint_violations: hasCompleteViolations
      ? results.reduce((total, result) => total + (result.violations?.length ?? 0), 0)
      : null,
    avg_tool_calls: hasCompleteToolCounts && measured.length
      ? round(measured.reduce((total, result) => total + (result.toolCalls ?? 0), 0) / measured.length, 1)
      : null,
    latency_ms_per_turn: turnMs.length
      ? { p50: percentile(turnMs, 50), p95: percentile(turnMs, 95) }
      : null,
    tokens: inputTokens !== null && outputTokens !== null ? { input: inputTokens, output: outputTokens } : null,
    est_cost_usd: cost,
    pricing_note: hasPricing
      ? `$${inputPricePerMillion}/M in, $${outputPricePerMillion}/M out`
      : "prices not set (EVAL_*_PRICE_PER_M)",
  };
}

function markdownValue(value: number | null): string {
  return value === null ? "Not captured" : String(value);
}

function resultNotes(result: EvalRecord): string {
  if (result.error) return result.error;
  const failedChecks = (result.checks ?? [])
    .filter((check) => check.pass === false)
    .map((check) => `${check.name}: ${check.detail}`);
  const notes = [...(result.violations ?? []), ...failedChecks];
  return notes.length ? notes.join("; ") : result.checks || result.violations ? "None" : "Details unavailable";
}

export function renderEvalReport(summary: EvalSummary, results: EvalRecord[]): string {
  const rows = results.map((result) => {
    const note = resultNotes(result).replace(/\|/g, "/").replace(/\r?\n/g, " ");
    return `| ${result.id} | ${result.category} | ${result.status} | ${result.toolCalls ?? "Not captured"} | ${note} |`;
  });
  const latency = summary.latency_ms_per_turn
    ? `${summary.latency_ms_per_turn.p50} ms / ${summary.latency_ms_per_turn.p95} ms`
    : "Not captured";
  const tokens = summary.tokens ? `${summary.tokens.input} / ${summary.tokens.output}` : "Not captured";
  const cost =
    summary.est_cost_usd === null
      ? `Not available (${summary.pricing_note})`
      : `$${summary.est_cost_usd} (${summary.pricing_note})`;

  return [
    `# Eval results (${summary.when})`,
    "",
    `Run: \`${summary.run_id}\` · Model: \`${summary.model || "not recorded"}\` · Base: ${summary.base_url}`,
    `Run state: ${summary.run_status}${summary.run_note ? `, ${summary.run_note}` : ""}`,
    "",
    "| Metric | Value |",
    "|---|---|",
    `| Intents recorded | ${summary.intents} |`,
    `| Judged intents | ${summary.judged} |`,
    `| Passed | ${summary.passed} |`,
    `| Agent failures | ${summary.failed} |`,
    `| Infrastructure errors | ${summary.infra_error} |`,
    `| Minute rate limits after retries | ${summary.rate_limited} |`,
    `| Success among judged | ${summary.task_success_pct}% (${summary.passed}/${summary.judged}) |`,
    `| Passed / total recorded | ${summary.passed_pct_total}% (${summary.passed}/${summary.intents}) |`,
    `| Constraint violations | ${markdownValue(summary.constraint_violations)} |`,
    `| Avg tool calls / judged intent | ${markdownValue(summary.avg_tool_calls)} |`,
    `| Latency per turn (p50 / p95) | ${latency} |`,
    `| Tokens (in / out) | ${tokens} |`,
    `| Est. cost | ${cost} |`,
    "",
    "| Intent | Category | Status | Tool calls | Notes |",
    "|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}
