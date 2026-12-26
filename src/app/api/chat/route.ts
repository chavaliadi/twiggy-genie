import { NextResponse } from "next/server";
import { convertToModelMessages, streamText, type UIMessage } from "ai";
import { extractToken, getCtx } from "@/server/auth/request";
import {
  buildAgentOptions,
  getPrimaryModel,
  isRetryableModelError,
  wrapTools,
} from "@/server/agent/agent";
import type { GateMessageLike } from "@/server/agent/gate";
import { openTwiggyTools, type TwiggyMcpHandle } from "@/server/agent/mcpClient";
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
  let handle: TwiggyMcpHandle | null = null;
  const closeHandle = () => {
    if (handle) {
      const current = handle;
      handle = null;
      void current.close();
    }
  };
  req.signal.addEventListener("abort", closeHandle, { once: true });

  try {
    handle = await openTwiggyTools(token);
    const wrapped = wrapTools(handle.tools, messages as unknown as GateMessageLike[]);
    const modelMessages = await convertToModelMessages(messages, {
      tools: wrapped,
      ignoreIncompleteToolCalls: true,
    });
    const shared = buildAgentOptions(ctx.profile, wrapped);
    const primary = getPrimaryModel();

    // streamText does not throw synchronously; provider fallback lives only in runGenie().
    const result = streamText({
      ...shared,
      model: primary.model,
      messages: modelMessages,
      abortSignal: req.signal,
      onFinish: () => {
        closeHandle();
      },
      onError: ({ error }) => {
        console.error("[chat] stream error:", error);
        closeHandle();
      },
    });

    return result.toUIMessageStreamResponse({
      onError: (error) => {
        console.error("[chat] ui stream error:", error);
        return isRetryableModelError(error)
          ? "Genie hit a model limit or error. Please retry in a moment."
          : "Something went wrong while responding. Please try again.";
      },
    });
  } catch (err) {
    closeHandle();
    console.error("[chat] stream failed:", err);
    return NextResponse.json(
      { ok: false, error: { code: "INTERNAL_ERROR", message: "Genie failed to start a response." } },
      { status: 500 },
    );
  }
}
