import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  appendEvalEvent,
  appendEvalRecord,
  isDailyTokenLimitError,
  isInfrastructureError,
  readEvalJournal,
  renderEvalReport,
  summarizeEval,
  withOneInfrastructureRetry,
  type EvalRecord,
} from "../scripts/eval-support";

let tempDir: string | undefined;

afterEach(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  tempDir = undefined;
});

describe("eval journal", () => {
  it("appends one JSON record per line and reads them back", () => {
    tempDir = mkdtempSync(join(tmpdir(), "twiggy-eval-"));
    const path = join(tempDir, "run.jsonl");
    const first: EvalRecord = {
      id: "one",
      category: "given",
      text: "first",
      status: "passed",
      success: true,
      violations: [],
    };
    const second: EvalRecord = {
      id: "two",
      category: "given",
      text: "second",
      status: "infra_error",
      success: false,
      violations: [],
      error: "fetch failed",
    };
    const event = {
      type: "run_event" as const,
      event: "started" as const,
      when: "2026-12-27T00:00:00.000Z",
    };

    appendEvalRecord(path, first);
    appendEvalRecord(path, second);
    appendEvalEvent(path, event);

    expect(readFileSync(path, "utf8").trim().split("\n")).toHaveLength(3);
    expect(readEvalJournal(path)).toEqual([first, second, event]);
  });
});

describe("eval error classification", () => {
  it("distinguishes daily token exhaustion from retryable infrastructure errors", () => {
    expect(isDailyTokenLimitError(new Error("Groq tokens per day (TPD) limit reached"))).toBe(true);
    expect(isInfrastructureError(new Error("Groq returned HTTP 503"))).toBe(true);
    expect(isInfrastructureError(new Error("MCP error -32001: request timed out"))).toBe(true);
    expect(isInfrastructureError(new Error("invalid user request"))).toBe(false);
  });

  it("retries one infrastructure failure after the configured delay", async () => {
    const attempts: number[] = [];
    const waits: number[] = [];
    const result = await withOneInfrastructureRetry(
      async (attempt) => {
        attempts.push(attempt);
        if (attempt === 1) throw new Error("fetch failed");
        return "ok";
      },
      async (milliseconds) => {
        waits.push(milliseconds);
      },
    );

    expect(result).toBe("ok");
    expect(attempts).toEqual([1, 2]);
    expect(waits).toEqual([15_000]);
  });

  it("does not retry a daily token limit", async () => {
    const attempts: number[] = [];
    await expect(
      withOneInfrastructureRetry(async (attempt) => {
        attempts.push(attempt);
        throw new Error("Groq tokens per day (TPD) limit reached");
      }, async () => undefined),
    ).rejects.toThrow("TPD");
    expect(attempts).toEqual([1]);
  });
});

describe("eval report", () => {
  it("reports judged success separately from passes over all recorded intents", () => {
    const results: EvalRecord[] = [
      { id: "pass", category: "given", text: "pass", status: "passed", success: true, violations: [], toolCalls: 2 },
      { id: "fail", category: "given", text: "fail", status: "failed", success: false, violations: ["unsafe"], toolCalls: 1 },
      {
        id: "infra",
        category: "given",
        text: "infra",
        status: "infra_error",
        success: false,
        violations: [],
        toolCalls: 0,
      },
    ];
    const summary = summarizeEval("test-run", "https://example.test", results, 0, 0, [
      {
        type: "run_event",
        event: "stopped",
        when: "2026-12-27T00:00:00.000Z",
        detail: "Groq daily token limit reached before intent next",
      },
    ]);
    const report = renderEvalReport(summary, results);

    expect(summary.task_success_pct).toBe(50);
    expect(summary.passed_pct_total).toBe(33.3);
    expect(summary.failed).toBe(1);
    expect(summary.infra_error).toBe(1);
    expect(summary.run_status).toBe("stopped");
    expect(report).toContain("Success among judged | 50% (1/2)");
    expect(report).toContain("Passed / total recorded | 33.3% (1/3)");
    expect(report).toContain("Run state: stopped, Groq daily token limit reached before intent next");
  });
});
