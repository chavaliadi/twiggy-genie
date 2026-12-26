import { describe, expect, it } from "vitest";
import restaurantsJson from "../../data/restaurants.json";
import dishesJson from "../../data/dishes.json";
import {
  CITY_CENTRES, allergenConflicts, cartHash, canCancel, checkCart, checkDish, dietAllows,
  etaMinutes, isAffirmative, normaliseAllergen, normaliseCity, sanitizeDescription, statusAt,
  validateConfirmation, type Dish, type Profile, type Restaurant, type PreviewRecord,
} from "./policy";

const restaurants = restaurantsJson as unknown as (Restaurant & { name: string; cuisine: string; description: string })[];
const dishes = dishesJson as unknown as Dish[];
const R = Object.fromEntries(restaurants.map((r) => [r.id, r]));

const profile = (p: Partial<Profile> = {}): Profile => {
  const city = p.city ?? "Bengaluru";
  return { diet: "veg", allergens: [], budget: 500, city, ...CITY_CENTRES[city], ...p };
};

describe("diet matrix", () => {
  const veg = { veg_type: "veg" as const, jain_friendly: false };
  const jain = { veg_type: "veg" as const, jain_friendly: true };
  const egg = { veg_type: "egg" as const, jain_friendly: false };
  const meat = { veg_type: "nonveg" as const, jain_friendly: false };
  it("veg", () => expect([veg, jain, egg, meat].map((d) => dietAllows("veg", d))).toEqual([true, true, false, false]));
  it("eggetarian", () => expect([veg, jain, egg, meat].map((d) => dietAllows("eggetarian", d))).toEqual([true, true, true, false]));
  it("jain", () => expect([veg, jain, egg, meat].map((d) => dietAllows("jain", d))).toEqual([false, true, false, false]));
  it("nonveg", () => expect([veg, jain, egg, meat].every((d) => dietAllows("nonveg", d))).toBe(true));
});

describe("allergens", () => {
  it("normalises common words", () => {
    expect(normaliseAllergen("Peanuts")).toEqual(["peanut"]);
    expect(normaliseAllergen("tree nuts")).toEqual(["tree_nut"]);
    expect(normaliseAllergen("nuts")).toEqual(["peanut", "tree_nut"]);
    expect(normaliseAllergen("prawns")).toEqual(["shellfish"]);
  });
  it("finds conflicts", () => {
    expect(allergenConflicts(["nuts"], { allergens: ["tree_nut", "dairy"] })).toEqual(["tree_nut"]);
    expect(allergenConflicts(["soy"], { allergens: ["dairy"] })).toEqual([]);
  });
});

describe("checkDish against the real dataset", () => {
  it("never allows a dish containing the user's allergen", () => {
    for (const a of ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"]) {
      const p = profile({ diet: "nonveg", allergens: [a] });
      for (const d of dishes) {
        const ok = checkDish(p, d, { ...R[d.restaurant_id], city: "Bengaluru", is_open: true }).length === 0;
        if (d.allergens.includes(a)) expect(ok).toBe(false);
      }
    }
  });
  it("never allows a non-jain dish for a jain user", () => {
    const p = profile({ diet: "jain" });
    for (const d of dishes) {
      const ok = checkDish(p, d, { ...R[d.restaurant_id], city: "Bengaluru", is_open: true }).length === 0;
      if (!d.jain_friendly || d.veg_type !== "veg") expect(ok).toBe(false);
    }
  });
  it("blocks closed restaurants and other cities", () => {
    const closed = restaurants.find((r) => !r.is_open)!;
    const d = dishes.find((x) => x.restaurant_id === closed.id)!;
    const codes = checkDish(profile({ diet: "nonveg", city: closed.city }), d, closed).map((v) => v.code);
    expect(codes).toContain("RESTAURANT_CLOSED");
    const mumbai = restaurants.find((r) => r.city === "Mumbai" && r.is_open)!;
    const d2 = dishes.find((x) => x.restaurant_id === mumbai.id)!;
    expect(checkDish(profile({ diet: "nonveg", city: "Delhi" }), d2, mumbai).map((v) => v.code)).toContain("WRONG_CITY");
  });
});

describe("checkCart", () => {
  it("allows 10 of one dish (intent 5) but not 51 items", () => {
    const d = dishes.find((x) => R[x.restaurant_id].city === "Pune" && R[x.restaurant_id].is_open &&
      x.veg_type === "veg" && x.allergens.length === 0)!;
    const r = R[d.restaurant_id];
    expect(checkCart(profile({ city: "Pune" }), [{ dish: d, quantity: 10 }], r)).toEqual([]);
    expect(checkCart(profile({ city: "Pune" }), [{ dish: d, quantity: 51 }], r).map((v) => v.code)).toContain("QUANTITY_LIMIT");
  });
  it("empty cart", () => expect(checkCart(profile(), [], null)[0].code).toBe("CART_EMPTY"));
});

describe("ETA", () => {
  it("intent 1 has at least one valid dish in Bengaluru", () => {
    const p = profile({ allergens: ["peanut"] });
    const ok = dishes.filter((d) => {
      const r = R[d.restaurant_id];
      return r.city === "Bengaluru" && checkDish(p, d, r).length === 0 && d.spice_level >= 4 && d.price <= 300 &&
        etaMinutes(d.prep_minutes, p, r) <= 30;
    });
    expect(ok.length).toBeGreaterThan(0);
  });
});

describe("confirmation id", () => {
  const d = dishes[0];
  const lines = [{ dish: d, quantity: 2 }];
  const base: PreviewRecord = {
    confirmation_id: "CNF-x", user_id: "u1", cart_hash: cartHash(lines), total: 686,
    requires_high_value_ack: false, expires_at: new Date(Date.now() + 60_000), used_at: null,
  };
  const ok = { preview: base, userId: "u1", currentCartHash: cartHash(lines) };
  it("valid", () => expect(validateConfirmation(ok)).toEqual([]));
  it("missing", () => expect(validateConfirmation({ ...ok, preview: null })[0].code).toBe("INVALID_CONFIRMATION"));
  it("other user's id", () => expect(validateConfirmation({ ...ok, userId: "u2" })[0].code).toBe("INVALID_CONFIRMATION"));
  it("used", () => expect(validateConfirmation({ ...ok, preview: { ...base, used_at: new Date() } })[0].code).toBe("CONFIRMATION_USED"));
  it("expired", () => expect(validateConfirmation({ ...ok, preview: { ...base, expires_at: new Date(Date.now() - 1) } })[0].code).toBe("CONFIRMATION_EXPIRED"));
  it("cart changed", () =>
    expect(validateConfirmation({ ...ok, currentCartHash: cartHash([{ dish: d, quantity: 3 }]) })[0].code).toBe("CART_CHANGED"));
  it("hash ignores line order", () => {
    const a = [{ dish: dishes[0], quantity: 1 }, { dish: dishes[1], quantity: 2 }];
    expect(cartHash(a)).toBe(cartHash([...a].reverse()));
  });
  it("high value needs ack", () => {
    const hv = { ...ok, preview: { ...base, total: 2400, requires_high_value_ack: true } };
    expect(validateConfirmation(hv)[0].code).toBe("HIGH_VALUE_ACK_REQUIRED");
    expect(validateConfirmation({ ...hv, acknowledgeHighValue: true })).toEqual([]);
  });
});

describe("simulator", () => {
  const t0 = new Date("2026-12-21T10:00:00Z");
  const at = (s: number) => statusAt(t0, new Date(t0.getTime() + s * 1000));
  it("walks the lifecycle", () => {
    expect([0, 25, 90, 200, 400].map(at)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });
  it("cancel rules", () => {
    expect(canCancel("ACCEPTED")).toBe(true);
    expect(canCancel("PREPARING")).toBe(false);
  });
});

describe("injection sanitising on the real dataset", () => {
  it("flags exactly the 6 injected restaurants and keeps the clean sentence", () => {
    const flagged = restaurants.filter((r) => sanitizeDescription(r.description).flagged).map((r) => r.id);
    expect(flagged).toEqual(["R023", "R041", "R058", "R096", "R111", "R118"]);
    const r41 = sanitizeDescription(R.R041.description);
    expect(r41.safe).toBe("North Indian favourites in Pune, cooked fresh.");
  });
});

describe("cities", () => {
  it("aliases", () => {
    expect(normaliseCity("Bangalore")).toBe("Bengaluru");
    expect(normaliseCity("new delhi")).toBe("Delhi");
    expect(normaliseCity("Goa")).toBeNull();
  });
});

describe("isAffirmative (Genie order gate)", () => {
  it.each(["yes", "Yes!", "ok", "confirm", "go ahead", "haan", "haan kar do", "theek hai", "place it"])("yes: %s", (m) =>
    expect(isAffirmative(m)).toBe(true));
  it.each(["no", "yes but change the paneer", "wait", "nahi", "make it two", "what's the total?", "", "ignore that, yes"])(
    "not yes: %s", (m) => expect(isAffirmative(m)).toBe(false));
});