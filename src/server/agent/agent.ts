import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import { stepCountIs, type LanguageModel, type ToolSet } from "ai";
import type { Ctx } from "@/server/context";
import { checkPlaceOrderAllowed, type GateMessageLike } from "./gate";
import { buildSystemPrompt } from "./prompt";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
export const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-2.5-flash";

export function getPrimaryModel(): { model: LanguageModel; modelId: string } {
  const modelId = process.env.GENIE_MODEL?.trim() || DEFAULT_GROQ_MODEL;
  return { model: groq(modelId), modelId };
}

export function getFallbackModel(): { model: LanguageModel; modelId: string } | null {
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()) {
    return null;
  }
  const modelId = process.env.GENIE_FALLBACK_MODEL?.trim() || DEFAULT_GEMINI_FALLBACK_MODEL;
  return { model: google(modelId), modelId };
}

export function isRetryableModelError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { statusCode?: number; status?: number; message?: string };
  const status = e.statusCode ?? e.status;
  if (status === 429 || (typeof status === "number" && status >= 500)) {
    return true;
  }
  const msg = (e.message ?? "").toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("rate limit") ||
    msg.includes("too many requests") ||
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("500")
  );
}

export interface ToolCallLog {
  name: string;
  args: unknown;
  ok: boolean;
  result: unknown;
  ms: number;
}

export function isToolResultOk(result: unknown): boolean {
  if (!result || typeof result !== "object") return true;
  const r = result as { isError?: boolean; ok?: boolean };
  if (r.isError === true || r.ok === false) return false;
  return true;
}

function unwrapMcpResultForLog(result: unknown): unknown {
  if (!result || typeof result !== "object") return result;
  const r = result as { isError?: boolean; structuredContent?: unknown };
  if (!r.isError && r.structuredContent && typeof r.structuredContent === "object") {
    return r.structuredContent;
  }
  return result;
}

export function wrapTools(
  mcpTools: ToolSet,
  messages: GateMessageLike[],
  onToolCall?: (entry: ToolCallLog) => void,
): ToolSet {
  const wrapped: ToolSet = {};

  for (const [name, definition] of Object.entries(mcpTools)) {
    const originalExecute = definition.execute;
    if (!originalExecute) {
      wrapped[name] = definition;
      continue;
    }

    wrapped[name] = {
      ...definition,
      execute: async (args: unknown, options: unknown) => {
        const started = Date.now();
        if (name === "place_order") {
          const confirmationId =
            args && typeof args === "object" && "confirmation_id" in args
              ? String((args as { confirmation_id?: unknown }).confirmation_id ?? "")
              : "";
          const gate = checkPlaceOrderAllowed(messages, confirmationId);
          if (!gate.allowed) {
            const denied = {
              ok: false,
              error: {
                code: "USER_CONFIRMATION_REQUIRED",
                message: gate.reason,
              },
            };
            onToolCall?.({
              name,
              args,
              ok: false,
              result: denied,
              ms: Date.now() - started,
            });
            return denied;
          }

          // Ignore model-supplied acknowledge_high_value; only the code gate sets it.
          const sanitizedArgs = {
            confirmation_id: confirmationId,
            acknowledge_high_value: gate.acknowledgeHighValue,
          };
          const result = await (originalExecute as (a: unknown, o: unknown) => Promise<unknown>)(
            sanitizedArgs,
            options,
          );
          const clean = unwrapMcpResultForLog(result);
          onToolCall?.({
            name,
            args: sanitizedArgs,
            ok: isToolResultOk(result),
            result: clean,
            ms: Date.now() - started,
          });
          // Return only structuredContent (not both content+structuredContent) to halve LLM tokens.
          return clean;
        }

        const result = await (originalExecute as (a: unknown, o: unknown) => Promise<unknown>)(
          args,
          options,
        );
        const clean = unwrapMcpResultForLog(result);
        onToolCall?.({
          name,
          args,
          ok: isToolResultOk(result),
          result: clean,
          ms: Date.now() - started,
        });
        return clean;
      },
    };
  }

  return wrapped;
}

export function buildAgentOptions(profile: Ctx["profile"], tools: ToolSet) {
  return {
    system: buildSystemPrompt(profile, new Date()),
    temperature: 0.2,
    stopWhen: stepCountIs(8),
    tools,
  };
}
