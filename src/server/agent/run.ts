import { generateText, type ModelMessage } from "ai";
import { userFromToken } from "@/server/auth/tokens";
import {
  buildAgentOptions,
  getFallbackModel,
  getPrimaryModel,
  isRetryableModelError,
  wrapTools,
  type ToolCallLog,
} from "./agent";
import type { GateMessageLike } from "./gate";
import { openTwiggyTools } from "./mcpClient";

export type GenieInputMessage =
  | { role: "user" | "assistant"; content: string }
  | ModelMessage;

export interface RunGenieResult {
  text: string;
  toolCalls: ToolCallLog[];
  usage: { inputTokens: number; outputTokens: number };
  model: string;
  // Returned so multi-turn eval callers can append tool/preview messages for the order gate.
  responseMessages: ModelMessage[];
}

/**
 * Non-streaming Genie runner used by evals and smoke scripts.
 * Multi-turn callers should append `result.responseMessages` before adding the next `{ role: "user", content }`.
 */
export async function runGenie(args: {
  token: string;
  messages: GenieInputMessage[];
  maxRetries?: number;
}): Promise<RunGenieResult> {
  const ctx = await userFromToken(args.token);
  if (!ctx) {
    throw new Error("Invalid or expired token passed to runGenie.");
  }

  const handle = await openTwiggyTools(args.token);
  try {
    const toolCalls: ToolCallLog[] = [];
    const wrapped = wrapTools(
      handle.tools,
      args.messages as unknown as GateMessageLike[],
      (entry) => toolCalls.push(entry),
    );
    const shared = buildAgentOptions(ctx.profile, wrapped);
    const primary = getPrimaryModel();

    let modelUsed = primary.modelId;
    let result;
    try {
      result = await generateText({
        ...shared,
        model: primary.model,
        messages: args.messages as ModelMessage[],
        maxRetries: args.maxRetries,
      });
    } catch (err) {
      const fallback = getFallbackModel();
      if (args.maxRetries === 0 || !fallback || !isRetryableModelError(err)) {
        throw err;
      }
      modelUsed = fallback.modelId;
      toolCalls.length = 0;
      result = await generateText({
        ...shared,
        model: fallback.model,
        messages: args.messages as ModelMessage[],
        maxRetries: args.maxRetries,
      });
    }

    return {
      text: result.text,
      toolCalls,
      usage: {
        inputTokens: result.usage?.inputTokens ?? 0,
        outputTokens: result.usage?.outputTokens ?? 0,
      },
      model: modelUsed,
      responseMessages: result.responseMessages as ModelMessage[],
    };
  } finally {
    await handle.close();
  }
}
