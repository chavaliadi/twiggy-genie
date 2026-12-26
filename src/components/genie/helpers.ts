export const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searching restaurants",
  get_menu: "Reading menu",
  add_to_cart: "Adding to cart",
  update_cart_item: "Updating cart",
  clear_cart: "Clearing cart",
  view_cart: "Checking cart",
  preview_order: "Previewing order",
  place_order: "Placing order",
  track_order: "Tracking order",
  cancel_order: "Cancelling order",
  get_profile: "Checking profile",
};

export function summarizeToolArgs(name: string, input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const a = input as Record<string, unknown>;
  const parts: string[] = [];

  if (name === "search_restaurants") {
    if (typeof a.query === "string") parts.push(`"${a.query}"`);
    if (typeof a.cuisine === "string") parts.push(a.cuisine);
    if (typeof a.min_spice === "number") parts.push(`spice ≥${a.min_spice}`);
    if (typeof a.max_spice === "number") parts.push(`spice ≤${a.max_spice}`);
    if (typeof a.max_price === "number") parts.push(`under ₹${a.max_price}`);
    if (typeof a.max_eta_minutes === "number") parts.push(`≤${a.max_eta_minutes} min`);
    if (a.veg_only === true) parts.push("veg only");
  } else if (name === "get_menu" && typeof a.restaurant_id === "string") {
    parts.push(a.restaurant_id);
  } else if (name === "add_to_cart") {
    if (typeof a.dish_id === "string") parts.push(a.dish_id);
    if (typeof a.quantity === "number") parts.push(`×${a.quantity}`);
  } else if (name === "update_cart_item") {
    if (typeof a.dish_id === "string") parts.push(a.dish_id);
    if (typeof a.quantity === "number") {
      parts.push(a.quantity === 0 ? "remove" : `qty ${a.quantity}`);
    }
  } else if (name === "place_order" && typeof a.confirmation_id === "string") {
    parts.push(a.confirmation_id.slice(0, 12));
  } else if ((name === "track_order" || name === "cancel_order") && typeof a.order_id === "string") {
    parts.push(a.order_id);
  }

  return parts.join(" · ");
}

export interface UnwrappedToolOutput {
  isError: boolean;
  errorCode?: string;
  errorMessage?: string;
  data: Record<string, unknown> | null;
}

export function unwrapToolOutput(raw: unknown): UnwrappedToolOutput {
  if (!raw || typeof raw !== "object") {
    return { isError: false, data: null };
  }
  const obj = raw as Record<string, unknown>;

  if (obj.ok === false && obj.error && typeof obj.error === "object") {
    const err = obj.error as { code?: unknown; message?: unknown };
    return {
      isError: true,
      errorCode: typeof err.code === "string" ? err.code : "ERROR",
      errorMessage: typeof err.message === "string" ? err.message : undefined,
      data: null,
    };
  }

  if (obj.isError === true) {
    const firstText = Array.isArray(obj.content)
      ? obj.content.find(
          (p) => p && typeof p === "object" && "text" in p && typeof p.text === "string",
        )
      : null;
    const text = firstText ? (firstText as { text: string }).text : "ERROR";
    const match = text.match(/^([A-Z_]+):\s*(.*)$/);
    return {
      isError: true,
      errorCode: match ? match[1] : "ERROR",
      errorMessage: match ? match[2] : text,
      data: null,
    };
  }

  if (obj.structuredContent && typeof obj.structuredContent === "object") {
    return { isError: false, data: obj.structuredContent as Record<string, unknown> };
  }

  if (Array.isArray(obj.content)) {
    const firstText = obj.content.find(
      (p) => p && typeof p === "object" && "text" in p && typeof p.text === "string",
    ) as { text: string } | undefined;
    if (firstText) {
      try {
        const parsed = JSON.parse(firstText.text);
        if (parsed && typeof parsed === "object") {
          return { isError: false, data: parsed as Record<string, unknown> };
        }
      } catch {
        // Non-JSON text fallback.
      }
    }
  }

  return { isError: false, data: obj };
}

export function isSafetyBadge(badge: string): boolean {
  const lower = badge.toLowerCase();
  return lower === "veg" || lower === "jain" || lower.startsWith("no ");
}
