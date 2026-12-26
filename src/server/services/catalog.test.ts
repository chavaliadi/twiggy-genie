import { describe, expect, it } from "vitest";
import restaurantsJson from "../../../data/restaurants.json";
import dishesJson from "../../../data/dishes.json";
import { CITY_CENTRES, sanitizeDescription, type Profile } from "@/lib/policy";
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
});
