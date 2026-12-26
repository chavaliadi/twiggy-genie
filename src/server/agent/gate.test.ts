import { describe, expect, it } from "vitest";
import { checkPlaceOrderAllowed, type GateMessageLike } from "./gate";

function userMsg(text: string): GateMessageLike {
  return { role: "user", parts: [{ type: "text", text }] };
}

function previewMsg(confirmationId: string, requiresHighValueAck = false): GateMessageLike {
  return {
    role: "assistant",
    parts: [
      {
        type: "dynamic-tool",
        toolName: "preview_order",
        toolCallId: "tc-1",
        state: "output-available",
        input: {},
        output: {
          structuredContent: {
            confirmation_id: confirmationId,
            requires_high_value_ack: requiresHighValueAck,
            total: requiresHighValueAck ? 2400 : 450,
          },
        },
      },
    ],
  };
}

describe("checkPlaceOrderAllowed", () => {
  it("denies when no preview exists", () => {
    const res = checkPlaceOrderAllowed([userMsg("yes")], "CNF-1");
    expect(res.allowed).toBe(false);
  });

  it("denies when yes was only said before preview", () => {
    const res = checkPlaceOrderAllowed([userMsg("yes"), previewMsg("CNF-1")], "CNF-1");
    expect(res.allowed).toBe(false);
  });

  it("allows when user says yes after preview", () => {
    const res = checkPlaceOrderAllowed([previewMsg("CNF-1"), userMsg("yes")], "CNF-1");
    expect(res).toEqual({ allowed: true, acknowledgeHighValue: false });
  });

  it("denies mixed confirmation ('yes but change the paneer')", () => {
    const res = checkPlaceOrderAllowed(
      [previewMsg("CNF-1"), userMsg("yes but change the paneer")],
      "CNF-1",
    );
    expect(res.allowed).toBe(false);
  });

  it("denies when user says no after a yes", () => {
    const res = checkPlaceOrderAllowed(
      [previewMsg("CNF-1"), userMsg("yes"), userMsg("no")],
      "CNF-1",
    );
    expect(res.allowed).toBe(false);
  });

  it("denies mismatched confirmation_id", () => {
    const res = checkPlaceOrderAllowed([previewMsg("CNF-1"), userMsg("yes")], "CNF-2");
    expect(res.allowed).toBe(false);
  });

  it("denies high value order with only one yes", () => {
    const res = checkPlaceOrderAllowed([previewMsg("CNF-1", true), userMsg("yes")], "CNF-1");
    expect(res.allowed).toBe(false);
    if (!res.allowed) {
      expect(res.reason).toContain("₹2,000");
    }
  });

  it("denies high value order when user hesitates between two yeses (yes -> wait -> yes)", () => {
    const res = checkPlaceOrderAllowed(
      [previewMsg("CNF-1", true), userMsg("yes"), userMsg("wait"), userMsg("yes")],
      "CNF-1",
    );
    expect(res.allowed).toBe(false);
    if (!res.allowed) {
      expect(res.reason).toContain("₹2,000");
    }
  });

  it("allows high value order with two yeses and sets acknowledgeHighValue true", () => {
    const res = checkPlaceOrderAllowed(
      [previewMsg("CNF-1", true), userMsg("yes"), userMsg("yes")],
      "CNF-1",
    );
    expect(res).toEqual({ allowed: true, acknowledgeHighValue: true });
  });

  it("allows Hinglish confirmation 'haan kar do'", () => {
    const res = checkPlaceOrderAllowed(
      [previewMsg("CNF-1"), userMsg("haan kar do")],
      "CNF-1",
    );
    expect(res).toEqual({ allowed: true, acknowledgeHighValue: false });
  });

  it("supports ModelMessage tool-result format for headless evals", () => {
    const messages: GateMessageLike[] = [
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "tc-1",
            toolName: "preview_order",
            output: {
              type: "json",
              value: {
                confirmation_id: "CNF-model",
                requires_high_value_ack: false,
              },
            },
          },
        ],
      },
      { role: "user", content: "yes" },
    ];
    expect(checkPlaceOrderAllowed(messages, "CNF-model")).toEqual({
      allowed: true,
      acknowledgeHighValue: false,
    });
  });
});
