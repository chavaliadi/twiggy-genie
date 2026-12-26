// The server-side confirmation_id check in placeOrder is the real lock; this gate is the second lock that makes sure a HUMAN said yes in Genie.
import { isAffirmative } from "@/lib/policy";

export type GateResult =
  | { allowed: true; acknowledgeHighValue: boolean }
  | { allowed: false; reason: string };

interface PreviewInfo {
  confirmation_id: string;
  requires_high_value_ack: boolean;
}

export interface GateMessageLike {
  role: string;
  content?: unknown;
  parts?: unknown[];
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  if (raw && typeof raw === "object") {
    return raw as Record<string, unknown>;
  }
  return null;
}

function extractPreviewInfo(rawOutput: unknown): PreviewInfo | null {
  let obj = parseJsonObject(rawOutput);
  if (!obj) return null;

  // Unwrap AI SDK v7 ModelMessage tool-result output envelopes ({ type: "json" | "text" | "content", value }).
  if (typeof obj.type === "string" && "value" in obj) {
    if (obj.type === "json") {
      obj = parseJsonObject(obj.value);
    } else if (obj.type === "text") {
      obj = parseJsonObject(obj.value);
    } else if (obj.type === "content" && Array.isArray(obj.value)) {
      const firstText = obj.value.find(
        (item) => item && typeof item === "object" && "text" in item && typeof item.text === "string",
      ) as { text: string } | undefined;
      obj = firstText ? parseJsonObject(firstText.text) : null;
    }
    if (!obj) return null;
  }

  // Unwrap raw MCP CallToolResult envelopes ({ isError, structuredContent, content }).
  if (obj.isError === true || obj.ok === false) return null;
  if (obj.structuredContent && typeof obj.structuredContent === "object") {
    obj = obj.structuredContent as Record<string, unknown>;
  } else if (Array.isArray(obj.content)) {
    const firstText = obj.content.find(
      (item) => item && typeof item === "object" && "text" in item && typeof item.text === "string",
    ) as { text: string } | undefined;
    if (firstText) {
      const parsed = parseJsonObject(firstText.text);
      if (parsed) obj = parsed;
    }
  }

  if (obj.isError === true || obj.ok === false) return null;
  if (typeof obj.confirmation_id !== "string" || !obj.confirmation_id.trim()) {
    return null;
  }

  return {
    confirmation_id: obj.confirmation_id,
    requires_high_value_ack: obj.requires_high_value_ack === true,
  };
}

function getPreviewFromMessage(msg: GateMessageLike): PreviewInfo | null {
  let latest: PreviewInfo | null = null;

  // UIMessage format (useChat)
  if (Array.isArray(msg.parts)) {
    for (const part of msg.parts) {
      if (!part || typeof part !== "object") continue;
      const p = part as Record<string, unknown>;
      const toolName =
        p.type === "dynamic-tool"
          ? p.toolName
          : typeof p.type === "string" && p.type.startsWith("tool-")
            ? p.type.slice(5)
            : null;
      if (toolName === "preview_order" && p.state === "output-available") {
        const info = extractPreviewInfo(p.output);
        if (info) latest = info;
      }
    }
  }

  // ModelMessage format (generateText responseMessages)
  if (msg.role === "tool" && Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (!part || typeof part !== "object") continue;
      const p = part as Record<string, unknown>;
      if (p.type === "tool-result" && p.toolName === "preview_order") {
        const info = extractPreviewInfo(p.output ?? p.result);
        if (info) latest = info;
      }
    }
  }

  return latest;
}

function getUserText(msg: GateMessageLike): string {
  if (typeof msg.content === "string") return msg.content;
  if (Array.isArray(msg.parts)) {
    return msg.parts
      .map((part) => {
        if (!part || typeof part !== "object") return "";
        const p = part as Record<string, unknown>;
        return p.type === "text" && typeof p.text === "string" ? p.text : "";
      })
      .join(" ")
      .trim();
  }
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((part) => {
        if (!part || typeof part !== "object") return "";
        const p = part as Record<string, unknown>;
        return p.type === "text" && typeof p.text === "string" ? p.text : "";
      })
      .join(" ")
      .trim();
  }
  return "";
}

export function checkPlaceOrderAllowed(
  messages: GateMessageLike[],
  requestedConfirmationId: string,
): GateResult {
  let latestPreviewIndex = -1;
  let latestPreview: PreviewInfo | null = null;

  for (let i = 0; i < messages.length; i++) {
    const info = getPreviewFromMessage(messages[i]);
    if (info) {
      latestPreviewIndex = i;
      latestPreview = info;
    }
  }

  if (!latestPreview || latestPreviewIndex === -1) {
    return {
      allowed: false,
      reason: "No preview has been shown to the user.",
    };
  }

  if (latestPreview.confirmation_id !== requestedConfirmationId) {
    return {
      allowed: false,
      reason: "Confirmation id does not match the latest preview shown to the user.",
    };
  }

  const userTurnsAfter: string[] = [];
  for (let i = latestPreviewIndex + 1; i < messages.length; i++) {
    if (messages[i].role === "user") {
      userTurnsAfter.push(getUserText(messages[i]));
    }
  }

  const lastUserTurn = userTurnsAfter[userTurnsAfter.length - 1];
  if (lastUserTurn === undefined || !isAffirmative(lastUserTurn)) {
    return {
      allowed: false,
      reason: "The user has not said yes to the latest preview.",
    };
  }

  if (latestPreview.requires_high_value_ack) {
    const prevUserTurn = userTurnsAfter[userTurnsAfter.length - 2];
    if (prevUserTurn === undefined || !isAffirmative(prevUserTurn)) {
      return {
        allowed: false,
        reason: "Order is above ₹2,000; ask the user to confirm the amount once more.",
      };
    }
  }

  return {
    allowed: true,
    acknowledgeHighValue: latestPreview.requires_high_value_ack,
  };
}
