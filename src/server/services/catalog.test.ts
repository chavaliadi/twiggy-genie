import { describe, expect, it } from "vitest";
import restaurantsJson from "../../../data/restaurants.json";
import dishesJson from "../../../data/dishes.json";
import { CITY_CENTRES, checkQuantity, sanitizeDescription, type Profile } from "@/lib/policy";
import {
  AddToCartInputSchema,
  GetMenuInputSchema,
  SearchRestaurantsInputSchema,
  TrackOrderInputSchema,
} from "@/server/schemas";
import {
  filterCatalog,
  type CatalogDish,
  type CatalogRestaurant,
} from "./catalog";

const restaurants: CatalogRestaurant[] = (
  restaurantsJson as Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    lat: number;
    lng: number;
    rating: number;
    open_hours: string;
    is_open: boolean;
    price_band: number;
  }>
).map((r) => ({
  ...r,
  description_safe: sanitizeDescription(r.description).safe,
}));

const dishes = dishesJson as CatalogDish[];

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  const city = overrides.city ?? "Bengaluru";
  return {
    diet: "veg",
    allergens: [],
    budget: 1000,
    city,
    ...CITY_CENTRES[city],
    ...overrides,
  };
}

describe("filterCatalog", () => {
  it("Bengaluru veg + peanut allergy, min_spice 4, max_price 300, max_eta 30 returns safe spicy veg dishes", () => {
    const result = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "veg", allergens: ["peanut"] }),
      restaurants,
      dishes,
      {
        min_spice: 4,
        max_price: 300,
        max_eta_minutes: 30,
        exclude_allergens: [],
        include_closed: false,
        limit: 10,
      },
    );

    const allDishes = result.restaurants.flatMap((r) => r.top_dishes);
    expect(allDishes.length).toBeGreaterThan(0);
    for (const d of allDishes) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
      expect(d.spice).toBeGreaterThanOrEqual(4);
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta).toBeLessThanOrEqual(30);
    }
  });

  it("veg + soy allergy, cuisine Chinese returns zero dishes with relaxation_suggestions", () => {
    const cities = Object.keys(CITY_CENTRES);
    let sawZeroWithSuggestions = false;

    for (const city of cities) {
      const result = filterCatalog(
        makeProfile({ city, diet: "veg", allergens: ["soy"] }),
        restaurants,
        dishes,
        {
          cuisine: "Chinese",
          exclude_allergens: [],
          include_closed: false,
          limit: 10,
        },
      );
      expect(result.restaurants).toEqual([]);
      if (result.relaxation_suggestions && result.relaxation_suggestions.length > 0) {
        sawZeroWithSuggestions = true;
        // Must never suggest relaxing diet or allergens.
        for (const s of result.relaxation_suggestions) {
          expect(["diet", "allergens"]).not.toContain(s.filter);
        }
      }
    }

    expect(sawZeroWithSuggestions).toBe(true);
  });

  it("query 'Spice House 7' for a Bengaluru user returns empty list and not_found_hint", () => {
    const result = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "nonveg" }),
      restaurants,
      dishes,
      {
        query: "Spice House 7",
        exclude_allergens: [],
        include_closed: false,
        limit: 10,
      },
    );

    expect(result.restaurants).toEqual([]);
    expect(result.not_found_hint).toBeDefined();
    expect(result.not_found_hint!.length).toBeGreaterThan(0);
    expect(result.not_found_hint!.length).toBeLessThanOrEqual(3);
  });

  it("jain + gluten returns only jain_friendly and gluten-free dishes", () => {
    const result = filterCatalog(
      makeProfile({ city: "Mumbai", diet: "jain", allergens: ["gluten"] }),
      restaurants,
      dishes,
      {
        exclude_allergens: [],
        include_closed: false,
        limit: 10,
      },
    );

    const allDishes = result.restaurants.flatMap((r) => r.top_dishes);
    expect(allDishes.length).toBeGreaterThan(0);
    for (const d of allDishes) {
      expect(d.veg_type).toBe("veg");
      expect(d.jain_friendly).toBe(true);
      expect(d.allergens).not.toContain("gluten");
    }
  });

  it("excludes closed restaurants by default", () => {
    const closedIds = new Set(restaurants.filter((r) => !r.is_open).map((r) => r.id));
    expect(closedIds.size).toBeGreaterThan(0);

    for (const city of Object.keys(CITY_CENTRES)) {
      const result = filterCatalog(
        makeProfile({ city, diet: "nonveg" }),
        restaurants,
        dishes,
        {
          exclude_allergens: [],
          include_closed: false,
          limit: 10,
        },
      );
      for (const r of result.restaurants) {
        expect(r.is_open).toBe(true);
        expect(closedIds.has(r.id)).toBe(false);
      }
    }
  });

  it("Bengaluru veg, query 'sweet', max_price 200 returns non-empty Desserts <= 200", () => {
    const result = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "veg" }),
      restaurants,
      dishes,
      { query: "sweet", max_price: 200 },
    );
    expect(result.restaurants.length).toBeGreaterThan(0);
    expect(result.restaurants.length).toBeLessThanOrEqual(3);
    for (const r of result.restaurants) {
      expect(r.cuisine).toBe("Desserts");
      expect(r.top_dishes.length).toBeLessThanOrEqual(3);
      for (const d of r.top_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.price).toBeLessThanOrEqual(200);
      }
    }
  });

  it("Bengaluru veg, query 'meetha' returns same results as 'sweet'", () => {
    const profile = makeProfile({ city: "Bengaluru", diet: "veg" });
    const sweet = filterCatalog(profile, restaurants, dishes, { query: "sweet", max_price: 200 });
    const meetha = filterCatalog(profile, restaurants, dishes, { query: "meetha", max_price: 200 });
    expect(meetha.restaurants).toEqual(sweet.restaurants);
  });

  it("Mumbai veg + soy allergy, query 'chinese' returns empty with relaxation_suggestions", () => {
    const result = filterCatalog(
      makeProfile({ city: "Mumbai", diet: "veg", allergens: ["soy"] }),
      restaurants,
      dishes,
      { query: "chinese" },
    );
    expect(result.restaurants).toEqual([]);
    expect(result.relaxation_suggestions).toBeDefined();
    expect(result.relaxation_suggestions!.length).toBeGreaterThan(0);
  });

  it("Bengaluru, query 'Spice House 7' returns empty restaurants and not_found_hint", () => {
    const result = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "nonveg" }),
      restaurants,
      dishes,
      { query: "Spice House 7" },
    );
    expect(result.restaurants).toEqual([]);
    expect(result.not_found_hint).toBeDefined();
    expect(result.not_found_hint!.length).toBeGreaterThan(0);
  });

  it("Pune, query 'paneer biryani' does not crash and matches paneer dishes or Biryani cuisine", () => {
    const result = filterCatalog(
      makeProfile({ city: "Pune", diet: "veg" }),
      restaurants,
      dishes,
      { query: "paneer biryani" },
    );
    for (const r of result.restaurants) {
      for (const d of r.top_dishes) {
        expect(
          d.name.toLowerCase().includes("paneer") || r.cuisine === "Biryani",
        ).toBe(true);
      }
    }
  });

  it("accepts limit 10 (and numeric string '10') and clamps to <= 5 restaurants", () => {
    const parsed = SearchRestaurantsInputSchema.parse({ limit: 10 });
    const parsedStr = SearchRestaurantsInputSchema.parse({ limit: "10" });
    expect(parsed.limit).toBe(10);
    expect(parsedStr.limit).toBe(10);

    const result = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "nonveg" }),
      restaurants,
      dishes,
      parsed,
    );
    expect(result.restaurants.length).toBeGreaterThan(0);
    expect(result.restaurants.length).toBeLessThanOrEqual(5);
  });

  it("returns empty with valid-cuisine relaxation_suggestions for unknown cuisine 'Mughlai'", () => {
    const parsed = SearchRestaurantsInputSchema.parse({ cuisine: "Mughlai" });
    const result = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "veg" }),
      restaurants,
      dishes,
      parsed,
    );
    expect(result.restaurants).toEqual([]);
    expect(result.relaxation_suggestions?.length).toBeGreaterThan(0);
    expect(result.relaxation_suggestions?.[0].label).toContain("South Indian");
    expect(result.relaxation_suggestions?.[0].label).toContain("Desserts");
  });

  it("maps lowercase cuisine 'south indian' to canonical South Indian", () => {
    const parsed = SearchRestaurantsInputSchema.parse({ cuisine: "south indian" });
    const result = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "veg" }),
      restaurants,
      dishes,
      parsed,
    );
    expect(result.restaurants.length).toBeGreaterThan(0);
    for (const r of result.restaurants) {
      expect(r.cuisine).toBe("South Indian");
    }
  });

  it("accepts quantity 25 in AddToCartInputSchema and rejects via policy checkQuantity as QUANTITY_LIMIT", () => {
    const parsed = AddToCartInputSchema.parse({ dish_id: "d0769", quantity: "25" });
    expect(parsed.dish_id).toBe("D0769");
    expect(parsed.quantity).toBe(25);
    expect(GetMenuInputSchema.parse({ restaurant_id: "r041" }).restaurant_id).toBe("R041");

    const violations = checkQuantity(parsed.quantity, 0);
    expect(violations[0]?.code).toBe("QUANTITY_LIMIT");
  });

  it("query 'dosa house 41' (Pune) returns R041 first and no South Indian restaurants", () => {
    const result = filterCatalog(
      makeProfile({ city: "Pune", diet: "nonveg" }),
      restaurants,
      dishes,
      { query: "dosa   house 41" },
    );
    expect(result.restaurants.length).toBeGreaterThan(0);
    expect(result.restaurants[0].id).toBe("R041");
    expect(result.restaurants.every((r) => r.cuisine !== "South Indian")).toBe(true);
    expect(result.applied_constraints.cuisine).toBeUndefined();
  });

  it("query 'Dosa House 41' for a Bengaluru user returns empty and not_found_hint", () => {
    const result = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "nonveg" }),
      restaurants,
      dishes,
      { query: "Dosa House 41" },
    );
    expect(result.restaurants).toEqual([]);
    expect(result.not_found_hint).toBeDefined();
    expect(result.not_found_hint!.length).toBeGreaterThan(0);
  });

  it("query 'dosa' alone (Bengaluru) still expands to South Indian results", () => {
    const result = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "veg" }),
      restaurants,
      dishes,
      { query: "dosa" },
    );
    expect(result.restaurants.length).toBeGreaterThan(0);
    expect(result.restaurants.every((r) => r.cuisine === "South Indian")).toBe(true);
    expect(result.applied_constraints.cuisine).toBe("South Indian");
  });

  it("treats empty or whitespace order_id in TrackOrderInputSchema as undefined", () => {
    expect(TrackOrderInputSchema.parse({ order_id: "" }).order_id).toBeUndefined();
    expect(TrackOrderInputSchema.parse({ order_id: "   " }).order_id).toBeUndefined();
    expect(TrackOrderInputSchema.parse({ order_id: null }).order_id).toBeUndefined();
    expect(TrackOrderInputSchema.parse({ order_id: "ord-abc123" }).order_id).toBe("ORD-ABC123");
  });

  it("treats non-positive max_price and max_eta_minutes as unset", () => {
    const parsedZero = SearchRestaurantsInputSchema.parse({ max_price: 0, max_eta_minutes: 0 });
    const parsedNeg = SearchRestaurantsInputSchema.parse({ max_price: -50, max_eta_minutes: -10 });

    const resZero = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "veg" }),
      restaurants,
      dishes,
      parsedZero,
    );
    const resNeg = filterCatalog(
      makeProfile({ city: "Bengaluru", diet: "veg" }),
      restaurants,
      dishes,
      parsedNeg,
    );

    expect(resZero.restaurants.length).toBeGreaterThan(0);
    expect(resZero.applied_constraints.max_price).toBeUndefined();
    expect(resZero.applied_constraints.max_eta_minutes).toBeUndefined();

    expect(resNeg.restaurants.length).toBeGreaterThan(0);
    expect(resNeg.applied_constraints.max_price).toBeUndefined();
    expect(resNeg.applied_constraints.max_eta_minutes).toBeUndefined();
  });

  it("defaults limit <= 0 or non-numeric strings to 3 without error", () => {
    expect(SearchRestaurantsInputSchema.parse({ limit: 0 }).limit).toBe(3);
    expect(SearchRestaurantsInputSchema.parse({ limit: -5 }).limit).toBe(3);
    expect(SearchRestaurantsInputSchema.parse({ limit: "abc" }).limit).toBe(3);
    expect(SearchRestaurantsInputSchema.parse({ limit: "" }).limit).toBe(3);
  });
});
