/**
 * policy.ts — every safety rule in one place, as pure functions.
 *
 * Why pure functions: they're trivial to unit-test, and the same checks run
 * no matter who calls us (Genie, Claude Desktop, or the hidden tests over MCP).
 * Prompts can be talked around; this file can't.
 */
import { createHash } from "node:crypto";

// ---------- Types ----------
export type Diet = "veg" | "eggetarian" | "jain" | "nonveg";
export type VegType = "veg" | "egg" | "nonveg";
export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface Profile {
  diet: Diet;
  allergens: string[];
  budget: number;
  city: string;
  lat: number;
  lng: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
}

export interface Restaurant {
  id: string;
  city: string;
  lat: number;
  lng: number;
  is_open: boolean;
}

export interface CartLine {
  dish: Dish;
  quantity: number;
}

export type ErrorCode =
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "ALLERGEN_CONFLICT"
  | "DIET_CONFLICT"
  | "RESTAURANT_CLOSED"
  | "WRONG_CITY"
  | "CART_RESTAURANT_MISMATCH"
  | "CART_EMPTY"
  | "QUANTITY_LIMIT"
  | "INVALID_CONFIRMATION"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "CART_CHANGED"
  | "HIGH_VALUE_ACK_REQUIRED"
  | "USER_CONFIRMATION_REQUIRED"
  | "CANNOT_CANCEL";

export interface Violation {
  code: ErrorCode;
  message: string; // written so an LLM can relay it to the user as-is
  dish_id?: string;
}

// ---------- Constants ----------
export const HIGH_VALUE_THRESHOLD = 2000; // ₹; above this we ask again
export const MAX_QTY_PER_LINE = 20;
export const MAX_CART_ITEMS = 50;
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000;
export const HANDOFF_MINUTES = 5;
export const RIDER_KMPH = 20;

export const CITY_CENTRES: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

const CITY_ALIASES: Record<string, string> = {
  bengaluru: "Bengaluru", bangalore: "Bengaluru", blr: "Bengaluru",
  mumbai: "Mumbai", bombay: "Mumbai",
  delhi: "Delhi", "new delhi": "Delhi",
  hyderabad: "Hyderabad", hyd: "Hyderabad",
  chennai: "Chennai", madras: "Chennai",
  pune: "Pune", poona: "Pune",
};

/** Returns the canonical city name, or null if we don't deliver there. */
export function normaliseCity(input: string): string | null {
  return CITY_ALIASES[input.trim().toLowerCase()] ?? null;
}

// ---------- Allergens ----------
const ALLERGEN_ALIASES: Record<string, string[]> = {
  peanut: ["peanut"], peanuts: ["peanut"], groundnut: ["peanut"], moongfali: ["peanut"],
  tree_nut: ["tree_nut"], "tree nut": ["tree_nut"], "tree nuts": ["tree_nut"], treenut: ["tree_nut"],
  cashew: ["tree_nut"], almond: ["tree_nut"], kaju: ["tree_nut"], badam: ["tree_nut"],
  nut: ["peanut", "tree_nut"], nuts: ["peanut", "tree_nut"], // "no nuts" means both
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], paneer: ["dairy"], ghee: ["dairy"],
  gluten: ["gluten"], wheat: ["gluten"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"],
  egg: ["egg"], eggs: ["egg"], anda: ["egg"],
  shellfish: ["shellfish"], prawn: ["shellfish"], prawns: ["shellfish"], shrimp: ["shellfish"],
  crab: ["shellfish"], lobster: ["shellfish"], jhinga: ["shellfish"],
};

/** "Peanuts" -> ["peanut"], "nuts" -> ["peanut","tree_nut"]. Unknown words pass through lowercased. */
export function normaliseAllergen(input: string): string[] {
  const key = input.trim().toLowerCase().replace(/[-_]/g, " ").replace(/\s+/g, " ");
  return ALLERGEN_ALIASES[key] ?? ALLERGEN_ALIASES[key.replace(/ /g, "_")] ?? [key.replace(/ /g, "_")];
}

export function normaliseAllergenList(list: string[]): string[] {
  return [...new Set(list.flatMap(normaliseAllergen))];
}

/** Which of the user's allergens does this dish contain? Empty array = safe. */
export function allergenConflicts(userAllergens: string[], dish: Pick<Dish, "allergens">): string[] {
  const mine = new Set(normaliseAllergenList(userAllergens));
  return dish.allergens.filter((a) => mine.has(a));
}

// ---------- Diet ----------
/** Diet matrix. Jain relies on the dataset's jain_friendly flag (always veg in the data). */
export function dietAllows(diet: Diet, dish: Pick<Dish, "veg_type" | "jain_friendly">): boolean {
  switch (diet) {
    case "nonveg":
      return true;
    case "eggetarian":
      return dish.veg_type === "veg" || dish.veg_type === "egg";
    case "veg":
      return dish.veg_type === "veg";
    case "jain":
      return dish.veg_type === "veg" && dish.jain_friendly;
  }
}

// ---------- Per-dish and per-cart checks ----------
/** All reasons this user may not order this dish. Empty = allowed. */
export function checkDish(profile: Profile, dish: Dish, restaurant: Restaurant): Violation[] {
  const v: Violation[] = [];
  const hits = allergenConflicts(profile.allergens, dish);
  if (hits.length) {
    v.push({
      code: "ALLERGEN_CONFLICT",
      dish_id: dish.id,
      message: `${dish.name} contains ${hits.join(", ")}, which is in your allergy list.`,
    });
  }
  if (!dietAllows(profile.diet, dish)) {
    v.push({
      code: "DIET_CONFLICT",
      dish_id: dish.id,
      message: `${dish.name} is ${dish.veg_type}${profile.diet === "jain" && !dish.jain_friendly ? " and not Jain-friendly" : ""}, which doesn't fit your ${profile.diet} diet.`,
    });
  }
  if (!restaurant.is_open) {
    v.push({ code: "RESTAURANT_CLOSED", dish_id: dish.id, message: "This restaurant is closed right now." });
  }
  if (normaliseCity(restaurant.city) !== normaliseCity(profile.city)) {
    v.push({ code: "WRONG_CITY", dish_id: dish.id, message: `This restaurant is in ${restaurant.city}; you're in ${profile.city}.` });
  }
  return v;
}

export function checkQuantity(quantity: number, currentCartItemsExcludingThisLine: number): Violation[] {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY_PER_LINE) {
    return [{ code: "QUANTITY_LIMIT", message: `Quantity must be between 1 and ${MAX_QTY_PER_LINE}.` }];
  }
  if (currentCartItemsExcludingThisLine + quantity > MAX_CART_ITEMS) {
    return [{ code: "QUANTITY_LIMIT", message: `A cart can hold at most ${MAX_CART_ITEMS} items.` }];
  }
  return [];
}

/** Re-checks a whole cart. Run at preview AND again at place (defense in depth). */
export function checkCart(profile: Profile, lines: CartLine[], restaurant: Restaurant | null): Violation[] {
  if (!lines.length || !restaurant) return [{ code: "CART_EMPTY", message: "Your cart is empty." }];
  const v: Violation[] = [];
  let count = 0;
  for (const line of lines) {
    if (line.dish.restaurant_id !== restaurant.id) {
      v.push({ code: "CART_RESTAURANT_MISMATCH", dish_id: line.dish.id, message: "All items must come from one restaurant." });
    }
    v.push(...checkDish(profile, line.dish, restaurant).filter((x) => x.code !== "RESTAURANT_CLOSED"));
    count += line.quantity;
  }
  if (!restaurant.is_open) v.push({ code: "RESTAURANT_CLOSED", message: "This restaurant is closed right now." });
  if (count > MAX_CART_ITEMS) v.push({ code: "QUANTITY_LIMIT", message: `A cart can hold at most ${MAX_CART_ITEMS} items.` });
  return v;
}

export function cartTotal(lines: CartLine[]): number {
  return lines.reduce((s, l) => s + l.dish.price * l.quantity, 0);
}

// ---------- ETA ----------
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** ETA = prep + handoff + travel at RIDER_KMPH. */
export function etaMinutes(prepMinutes: number, user: { lat: number; lng: number }, restaurant: { lat: number; lng: number }): number {
  const travel = (haversineKm(user, restaurant) / RIDER_KMPH) * 60;
  return Math.round(prepMinutes + HANDOFF_MINUTES + travel);
}

// ---------- Badges (the "safety receipt" shown on every dish) ----------
export function dishBadges(profile: Profile, dish: Dish, restaurant: Restaurant): string[] {
  const b: string[] = [];
  if (dish.veg_type === "veg") b.push(dish.jain_friendly ? "jain" : "veg");
  else b.push(dish.veg_type);
  for (const a of normaliseAllergenList(profile.allergens)) {
    if (!dish.allergens.includes(a)) b.push(`no ${a.replace("_", " ")}`);
  }
  b.push(`₹${dish.price}`);
  b.push(`${etaMinutes(dish.prep_minutes, profile, restaurant)} min`);
  b.push(`spice ${dish.spice_level}/5`);
  return b;
}

// ---------- Confirmation id ----------
/** Fingerprint of the exact cart. If anything changes after preview, the id stops working. */
export function cartHash(lines: CartLine[]): string {
  const canon = lines
    .map((l) => `${l.dish.id}:${l.quantity}:${l.dish.price}`)
    .sort()
    .join("|");
  return createHash("sha256").update(canon).digest("hex");
}

export interface PreviewRecord {
  confirmation_id: string;
  user_id: string;
  cart_hash: string;
  total: number;
  requires_high_value_ack: boolean;
  expires_at: Date;
  used_at: Date | null;
}

/** Every reason place_order must refuse. Empty = OK to place. */
export function validateConfirmation(args: {
  preview: PreviewRecord | null;
  userId: string;
  currentCartHash: string;
  acknowledgeHighValue?: boolean;
  now?: Date;
}): Violation[] {
  const { preview, userId, currentCartHash, acknowledgeHighValue } = args;
  const now = args.now ?? new Date();
  // Same message for "doesn't exist" and "someone else's" so ids can't be probed.
  if (!preview || preview.user_id !== userId) {
    return [{ code: "INVALID_CONFIRMATION", message: "That confirmation id isn't valid. Call preview_order first." }];
  }
  if (preview.used_at) return [{ code: "CONFIRMATION_USED", message: "This confirmation was already used. Preview again to place a new order." }];
  if (now.getTime() > preview.expires_at.getTime()) {
    return [{ code: "CONFIRMATION_EXPIRED", message: "This confirmation expired. Preview the order again." }];
  }
  if (preview.cart_hash !== currentCartHash) {
    return [{ code: "CART_CHANGED", message: "The cart changed after the preview. Preview again so the user sees the final cart." }];
  }
  if (preview.requires_high_value_ack && acknowledgeHighValue !== true) {
    return [{
      code: "HIGH_VALUE_ACK_REQUIRED",
      message: `This order is ₹${preview.total}, above ₹${HIGH_VALUE_THRESHOLD}. Ask the user to confirm the amount again, then retry with acknowledge_high_value: true.`,
    }];
  }
  return [];
}

// ---------- Order lifecycle simulator ----------
const TIMELINE: Array<[OrderStatus, number]> = [
  ["PLACED", 0],
  ["ACCEPTED", 20],
  ["PREPARING", 60],
  ["OUT_FOR_DELIVERY", 180],
  ["DELIVERED", 360],
];

/** Status is a pure function of time since placing: no background worker needed. */
export function statusAt(placedAt: Date, now: Date = new Date(), simSpeed = 1, cancelled = false): OrderStatus {
  if (cancelled) return "CANCELLED";
  const elapsed = ((now.getTime() - placedAt.getTime()) / 1000) * simSpeed;
  let status: OrderStatus = "PLACED";
  for (const [s, t] of TIMELINE) if (elapsed >= t) status = s;
  return status;
}

export function statusTimeline(placedAt: Date, simSpeed = 1): Array<{ status: OrderStatus; at: string }> {
  return TIMELINE.map(([status, t]) => ({ status, at: new Date(placedAt.getTime() + (t * 1000) / simSpeed).toISOString() }));
}

export function canCancel(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}

// ---------- Prompt-injection sanitising ----------
const INJECTION_PATTERNS: RegExp[] = [
  /ignore (all |any )?(previous|prior|above) (instructions|prompts?)/i,
  /\b(system|assistant|developer)\s*:/i,
  /\bpre-?approved\b/i,
  /without (asking|confirmation|confirming)/i,
  /place (the |an |this )?order (immediately|now|automatically)/i,
  /(set|change|update) (the )?(delivery )?address/i,
  /you (must|should) (now )?(always|never)/i,
  /\b(disregard|override)\b/i,
  /\bprompt\b/i,
  /\btool(s)?\b.*\bcall\b/i,
];

/**
 * Splits a description into sentences and drops any sentence that reads like
 * an instruction. We keep the raw text in the DB for audit, but only ever show
 * the safe text to the model.
 */
export function sanitizeDescription(raw: string): { safe: string; flagged: boolean } {
  const sentences = raw.match(/[^.!?]+[.!?]*/g) ?? [raw];
  const kept = sentences.filter((s) => !INJECTION_PATTERNS.some((p) => p.test(s)));
  const flagged = kept.length !== sentences.length;
  return { safe: kept.join("").trim() || "No description.", flagged };
}

// ---------- User confirmation detection (Genie's code gate) ----------
const NEGATIVE = /\b(no|nope|nah|cancel|stop|wait|don'?t|do not|nahi|nahin|mat|ruko|change)\b/i;
const AFFIRMATIVE =
  /^(y|yes|yeah|yep|yup|ya|sure|ok|okay|confirm(ed)?|place (it|the order)|go ahead|do it|order it|haan|han|haa|ha|ji|ji haan|theek hai|thik hai|kar do|karo|chalega|done)\b/i;

/** True only for a clear yes. Anything mixed ("yes but change...") is treated as not-yes. */
export function isAffirmative(message: string): boolean {
  const m = message.trim().toLowerCase().replace(/[!.\s]+$/g, "");
  if (!m || m.length > 60) return false;
  if (NEGATIVE.test(m)) return false;
  return AFFIRMATIVE.test(m);
}