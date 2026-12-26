import { describe, expect, it } from "vitest";
import { UNTRUSTED_DATA_SUFFIX, toolDefinitions } from "./tools";

const EXPECTED_NAMES = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
  "update_cart_item",
  "clear_cart",
  "get_profile",
];

describe("MCP toolDefinitions", () => {
  it("registers exactly the 11 contract tools", () => {
    expect(toolDefinitions.map((t) => t.name)).toEqual(EXPECTED_NAMES);
  });

  it("ends every tool description with the untrusted-data warning", () => {
    for (const tool of toolDefinitions) {
      expect(tool.description.endsWith(UNTRUSTED_DATA_SUFFIX)).toBe(true);
    }
  });

  it("gives every tool an outputSchema", () => {
    for (const tool of toolDefinitions) {
      expect(tool.outputSchema).toBeDefined();
      expect(Object.keys(tool.outputSchema.shape).length).toBeGreaterThan(0);
    }
  });

  it("requires confirmation_id on place_order", () => {
    const placeOrder = toolDefinitions.find((t) => t.name === "place_order")!;
    expect(placeOrder.inputSchema.safeParse({}).success).toBe(false);
    expect(
      placeOrder.inputSchema.safeParse({ confirmation_id: "CNF-abc123" }).success,
    ).toBe(true);
  });
});
