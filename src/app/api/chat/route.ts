import { convertToModelMessages, streamText, type UIMessage } from "ai";
import { extractToken, getCtx } from "@/server/auth/request";
import {
  buildAgentOptions,
  getFallbackModel,
  getPrimaryModel,
  isRetryableModelError,
  wrapTools,
} from "@/server/agent/agent";
import type { GateMessageLike } from "@/server/agent/gate";
import { openTwiggyTools } from "@/server/agent/mcpClient";
import { fail } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const ctx = await getCtx(req);
  const token = extractToken(req);
  if (!ctx || !token) {
    return fail("UNAUTHORIZED", "Please sign in to chat with Genie.", 401);
  }

  let body: { messages?: UIMessage[] };
  try {
    body = (await req.json()) as { messages?: UIMessage[] };
  } catch {
    return fail("VALIDATION_ERROR", "Invalid JSON body.", 400);
  }

  const messages = Array.isArray(body.messages) ? body.messages : [];
  const handle = await openTwiggyTools(token);

  const closeHandle = () => {
    void handle.close();
  };
  req.signal.addEventListener("abort", closeHandle, { once: true });

  try {
    const wrapped = wrapTools(handle.tools, messages as unknown as GateMessageLike[]);
    const modelMessages = await convertToModelMessages(messages, {
      tools: wrapped,
      ignoreIncompleteToolCalls: true,
    });
    const shared = buildAgentOptions(ctx.profile, wrapped);
    const primary = getPrimaryModel();

    const runStream = (model: typeof primary.model) =>
      streamText({
        ...shared,
        model,
        messages: modelMessages,
        abortSignal: req.signal,
        onFinish: () => {
          closeHandle();
        },
        onError: () => {
          closeHandle();
        },
      });

    let result;
    try {
      result = runStream(primary.model);
    } catch (err) {
      const fallback = getFallbackModel();
      if (!fallback || !isRetryableModelError(err)) {
        closeHandle();
        throw err;
      }
      result = runStream(fallback.model);
    }

    return result.toUIMessageStreamResponse();
  } catch (err) {
    closeHandle();
    console.error("[chat] stream failed:", err);
    return fail("VALIDATION_ERROR", "Genie failed to start a response.", 500);
  }
}
