"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useCallback, Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { unwrapToolOutput } from "./helpers";
import { LiveOrderTracker } from "./LiveOrderTracker";
import { PreviewCard } from "./PreviewCard";
import { ToolChip } from "./ToolChip";
import { useVoice } from "./useVoice";

const EXAMPLES = [
  "Something spicy under ₹300 in 30 min",
  "Light Jain lunch",
  "Kuch meetha bhejo under ₹200",
  "Track my order",
];

const CART_TOOLS = new Set([
  "add_to_cart",
  "update_cart_item",
  "clear_cart",
  "preview_order",
  "place_order",
]);

const ORDER_TOOLS = new Set(["place_order", "cancel_order"]);

function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

function LiteMarkdown({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: Array<{ kind: "list" | "text"; items: string[] }> = [];

  for (const line of lines) {
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    if (bullet) {
      const last = blocks[blocks.length - 1];
      if (last && last.kind === "list") last.items.push(bullet[1]);
      else blocks.push({ kind: "list", items: [bullet[1]] });
    } else {
      blocks.push({ kind: "text", items: [line] });
    }
  }

  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {blocks.map((block, idx) =>
        block.kind === "list" ? (
          <ul key={idx} className="list-disc space-y-0.5 pl-4">
            {block.items.map((item, j) => (
              <li key={j}>{renderInline(item)}</li>
            ))}
          </ul>
        ) : block.items[0].trim() === "" ? (
          <div key={idx} className="h-1" />
        ) : (
          <p key={idx}>{renderInline(block.items[0])}</p>
        ),
      )}
    </div>
  );
}

interface ChatProps {
  onCartChange: () => void;
  onOrderChange: () => void;
}

export function Chat({ onCartChange, onOrderChange }: ChatProps) {
  const transport = useMemo(() => new DefaultChatTransport({ api: "/api/chat" }), []);
  const { messages, sendMessage, regenerate, stop, status, error } = useChat({ transport });
  const [input, setInput] = useState("");
  const [answeredPreviews, setAnsweredPreviews] = useState<Set<string>>(() => new Set());
  const seenToolCalls = useRef<Set<string>>(new Set());
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const busy = status === "submitted" || status === "streaming";
  const prevStatusRef = useRef(status);
  const lastSpokenIdRef = useRef<string | null>(null);

  const submitRef = useRef<(text: string) => void>(() => {});
  const voice = useVoice({
    onInterim: useCallback((text: string) => setInput(text), []),
    onFinal: useCallback((text: string) => {
      setInput(text);
      submitRef.current(text);
    }, []),
  });

  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;
    if ((prev === "streaming" || prev === "submitted") && status === "ready") {
      const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
      if (lastAssistant && lastAssistant.id !== lastSpokenIdRef.current) {
        lastSpokenIdRef.current = lastAssistant.id;
        const textOnly = lastAssistant.parts
          .map((part) => {
            const p = part as Record<string, unknown>;
            return p.type === "text" && typeof p.text === "string" ? p.text : "";
          })
          .join(" ")
          .trim();
        if (textOnly) voice.speak(textOnly);
      }
    }
  }, [status, messages, voice]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  useEffect(() => {
    let cartDirty = false;
    let orderDirty = false;

    for (const msg of messages) {
      for (const part of msg.parts) {
        const p = part as Record<string, unknown>;
        const toolName =
          p.type === "dynamic-tool"
            ? String(p.toolName ?? "")
            : typeof p.type === "string" && p.type.startsWith("tool-")
              ? p.type.slice(5)
              : "";
        if (!toolName || p.state !== "output-available") continue;
        const callId = String(p.toolCallId ?? "");
        if (!callId || seenToolCalls.current.has(callId)) continue;
        seenToolCalls.current.add(callId);
        if (CART_TOOLS.has(toolName)) cartDirty = true;
        if (ORDER_TOOLS.has(toolName)) orderDirty = true;
      }
    }

    if (cartDirty) onCartChange();
    if (orderDirty) onOrderChange();
  }, [messages, onCartChange, onOrderChange]);

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    voice.cancelSpeech();
    setInput("");
    void sendMessage({ text: trimmed });
  }
  useEffect(() => {
    submitRef.current = submit;
  });

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit(input);
    }
  }

  function handlePreviewAction(confirmationId: string, reply: "yes" | "no") {
    setAnsweredPreviews((prev) => new Set(prev).add(confirmationId));
    submit(reply);
  }

  return (
    <section className="flex h-[calc(100vh-8.5rem)] min-h-[480px] flex-col rounded-xl border border-zinc-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2">
        <span className="text-xs font-medium text-zinc-500">Chat with Genie</span>
        {voice.ttsSupported && (
          <button
            type="button"
            onClick={voice.toggleSpeaker}
            className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              voice.speakerEnabled
                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
            }`}
            aria-pressed={voice.speakerEnabled}
          >
            {voice.speakerEnabled ? "🔊 Voice on" : "🔇 Voice off"}
          </button>
        )}
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
            <div>
              <h2 className="text-lg font-semibold text-zinc-900">
                What are you craving today?
              </h2>
              <p className="mt-1 text-sm text-zinc-500">
                Your diet and allergens are enforced on every search and order.
              </p>
            </div>
            <div className="flex max-w-lg flex-wrap justify-center gap-2">
              {EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => submit(example)}
                  className="rounded-full border border-zinc-200 bg-zinc-50 px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-400 hover:bg-zinc-100"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={`flex ${isUser ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${
                    isUser
                      ? "bg-zinc-900 text-white"
                      : "border border-zinc-200 bg-white text-zinc-900"
                  }`}
                >
                  {msg.parts.map((part, idx) => {
                    const p = part as Record<string, unknown>;
                    if (p.type === "text" && typeof p.text === "string") {
                      return isUser ? (
                        <p key={idx} className="whitespace-pre-wrap text-sm">
                          {p.text}
                        </p>
                      ) : (
                        <LiteMarkdown key={idx} text={p.text} />
                      );
                    }

                    const toolName =
                      p.type === "dynamic-tool"
                        ? String(p.toolName ?? "")
                        : typeof p.type === "string" && p.type.startsWith("tool-")
                          ? p.type.slice(5)
                          : "";

                    if (!toolName) return null;

                    const state = String(p.state ?? "");
                    const unwrapped = unwrapToolOutput(p.output);
                    const previewData =
                      toolName === "preview_order" &&
                      state === "output-available" &&
                      !unwrapped.isError &&
                      unwrapped.data &&
                      typeof unwrapped.data.confirmation_id === "string"
                        ? unwrapped.data
                        : null;
                    const placedData =
                      toolName === "place_order" &&
                      state === "output-available" &&
                      !unwrapped.isError &&
                      unwrapped.data &&
                      typeof unwrapped.data.order_id === "string"
                        ? unwrapped.data
                        : null;

                    return (
                      <div key={String(p.toolCallId ?? idx)}>
                        <ToolChip
                          toolName={toolName}
                          state={state}
                          input={p.input}
                          output={p.output}
                          errorText={
                            typeof p.errorText === "string" ? p.errorText : undefined
                          }
                        />
                        {previewData && (
                          <PreviewCard
                            preview={{
                              confirmation_id: String(previewData.confirmation_id),
                              items: Array.isArray(previewData.items)
                                ? (previewData.items as Array<{
                                    dish_id: string;
                                    name: string;
                                    quantity: number;
                                    line_total: number;
                                  }>)
                                : [],
                              total: Number(previewData.total ?? 0),
                              eta_minutes: Number(previewData.eta_minutes ?? 0),
                              address: String(previewData.address ?? ""),
                              over_budget: Boolean(previewData.over_budget),
                              requires_high_value_ack: Boolean(
                                previewData.requires_high_value_ack,
                              ),
                            }}
                            disabled={
                              busy ||
                              answeredPreviews.has(String(previewData.confirmation_id))
                            }
                            onConfirm={() =>
                              handlePreviewAction(
                                String(previewData.confirmation_id),
                                "yes",
                              )
                            }
                            onCancel={() =>
                              handlePreviewAction(
                                String(previewData.confirmation_id),
                                "no",
                              )
                            }
                          />
                        )}
                        {placedData && (
                          <div className="my-2">
                            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                              <div className="font-semibold">
                                Order placed · {String(placedData.order_id)}
                              </div>
                              <div className="mt-0.5 text-emerald-800">
                                ₹{String(placedData.total)} · {String(placedData.eta_minutes)}{" "}
                                min ETA
                              </div>
                            </div>
                            <LiveOrderTracker
                              orderId={String(placedData.order_id)}
                              initialStatus={String(placedData.status ?? "PLACED")}
                              initialEta={Number(placedData.eta_minutes ?? 0)}
                              onStatusChange={onOrderChange}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}

        {error && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            <span>{error.message || "Something went wrong while contacting Genie."}</span>
            <button
              type="button"
              onClick={() => void regenerate()}
              className="rounded border border-red-300 bg-white px-2.5 py-1 font-medium hover:bg-red-100"
            >
              Retry
            </button>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-zinc-200 p-3">
        <div className="flex items-end gap-2">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            disabled={busy}
            placeholder="Ask Genie for dinner, edits, or order status..."
            className="max-h-32 flex-1 resize-none rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none disabled:bg-zinc-50"
          />
          {voice.micSupported && !busy && (
            <button
              type="button"
              onClick={voice.listening ? voice.stopListening : voice.startListening}
              aria-label={voice.listening ? "Stop listening" : "Start voice input"}
              className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                voice.listening
                  ? "animate-pulse border-red-300 bg-red-50 text-red-700"
                  : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              {voice.listening ? "Listening…" : "🎤"}
            </button>
          )}
          {busy ? (
            <button
              type="button"
              onClick={stop}
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
            >
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={() => submit(input)}
              disabled={!input.trim()}
              className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
            >
              Send
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
