"use client";

import { useState } from "react";
import { summarizeToolArgs, TOOL_LABELS, unwrapToolOutput } from "./helpers";

interface ToolChipProps {
  toolName: string;
  state: string;
  input: unknown;
  output: unknown;
  errorText?: string;
}

export function ToolChip({ toolName, state, input, output, errorText }: ToolChipProps) {
  const [expanded, setExpanded] = useState(false);

  const label = TOOL_LABELS[toolName] ?? toolName;
  const summary = summarizeToolArgs(toolName, input);
  const running = state === "input-streaming" || state === "input-available";
  const unwrapped = unwrapToolOutput(output);
  const isError = state === "output-error" || state === "output-denied" || unwrapped.isError;
  const code = unwrapped.errorCode ?? (state === "output-error" ? "ERROR" : undefined);

  return (
    <div className="my-1 max-w-full">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className={`flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-left text-xs transition-colors ${
          isError
            ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
            : running
              ? "border-amber-200 bg-amber-50 text-amber-800"
              : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
        }`}
      >
        <span className="shrink-0">
          {running ? (
            <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-amber-400 border-t-transparent align-[-1px]" />
          ) : isError ? (
            "⛔"
          ) : (
            "✅"
          )}
        </span>
        <span className="font-medium">{label}</span>
        {summary && <span className="truncate text-zinc-500">· {summary}</span>}
        {isError && code && (
          <span className="shrink-0 rounded bg-red-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-800">
            {code}
          </span>
        )}
      </button>
      {expanded && (
        <div className="mt-1 space-y-1.5 rounded-md border border-zinc-200 bg-zinc-50 p-2 text-[11px]">
          <div>
            <div className="mb-0.5 font-medium text-zinc-500">Args</div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-zinc-800">
              {JSON.stringify(input ?? {}, null, 2)}
            </pre>
          </div>
          <div>
            <div className="mb-0.5 font-medium text-zinc-500">Result</div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-zinc-800">
              {errorText ?? JSON.stringify(output ?? null, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
