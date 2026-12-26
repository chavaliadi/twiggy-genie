import { eq, inArray } from "drizzle-orm";
import {
  allergenConflicts,
  checkDish,
  dietAllows,
  dishBadges,
  etaMinutes,
  normaliseAllergenList,
  normaliseCity,
  type Dish,
  type Profile,
  type Restaurant,
} from "@/lib/policy";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { dishes as dishesTable, restaurants as restaurantsTable } from "@/server/db/schema";
import { ServiceError } from "@/server/http";
import {
  CUISINES,
  type GetMenuOutput,
  type SearchRestaurantsInput,
  type SearchRestaurantsOutput,
} from "@/server/schemas";

export interface CatalogRestaurant extends Restaurant {
  name: string;
  cuisine: string;
  description_safe: string;
  rating: number;
  open_hours: string;
  price_band: number;
}

export interface CatalogDish extends Dish {
  rating: number;
}

// Multi-word phrases checked before single-word synonyms.
const CUISINE_SYNONYMS: Array<[string, string]> = [
  ["south indian", "South Indian"],
  ["north indian", "North Indian"],
  ["street food", "Street Food"],
  ["fried rice", "Chinese"],
  ["sweet", "Desserts"],
  ["sweets", "Desserts"],
  ["meetha", "Desserts"],
  ["mithai", "Desserts"],
  ["dessert", "Desserts"],
  ["desserts", "Desserts"],
  ["chinese", "Chinese"],
  ["noodles", "Chinese"],
  ["manchurian", "Chinese"],
  ["dosa", "South Indian"],
  ["idli", "South Indian"],
  ["vada", "South Indian"],
  ["curry", "North Indian"],
  ["roti", "North Indian"],
  ["naan", "North Indian"],
  ["dal", "North Indian"],
  ["chaat", "Street Food"],
  ["snack", "Street Food"],
  ["snacks", "Street Food"],
  ["salad", "Healthy"],
  ["light", "Healthy"],
  ["healthy", "Healthy"],
  ["diet", "Healthy"],
  ["fish", "Seafood"],
  ["prawn", "Seafood"],
  ["prawns", "Seafood"],
  ["seafood", "Seafood"],
  ["biryani", "Biryani"],
  ["biriyani", "Biryani"],
  ["biryanis", "Biryani"],
];

const CUISINE_SYNONYM_MAP = new Map<string, string>(CUISINE_SYNONYMS);
const CANONICAL_CUISINE_MAP = new Map<string, string>(
  CUISINES.map((c) => [c.toLowerCase(), c]),
);

function normalizeSpaces(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

function mapCuisine(raw: string): string | null {
  const normalized = normalizeSpaces(raw);
  if (!normalized) return null;
  return CANONICAL_CUISINE_MAP.get(normalized) ?? CUISINE_SYNONYM_MAP.get(normalized) ?? null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface ResolvedQuery {
  effectiveCuisine?: string;
  textQuery?: string;
  matchedCuisines: Set<string>;
  extraTokens: string[];
}

function resolveQuery(rawQuery: string | undefined, explicitCuisine: string | undefined): ResolvedQuery {
  const matchedCuisines = new Set<string>();
  const trimmed = rawQuery?.trim();
  if (!trimmed) {
    return {
      effectiveCuisine: explicitCuisine,
      textQuery: undefined,
      matchedCuisines,
      extraTokens: [],
    };
  }

  const normalized = trimmed.toLowerCase().replace(/\s+/g, " ");
  const exactCuisine = CUISINE_SYNONYM_MAP.get(normalized);
  if (exactCuisine) {
    // Whole query maps to a cuisine: filter by cuisine and drop the text filter.
    return {
      effectiveCuisine: explicitCuisine ?? exactCuisine,
      textQuery: undefined,
      matchedCuisines: new Set([exactCuisine]),
      extraTokens: [],
    };
  }

  // Mixed query (e.g. "paneer biryani"): extract cuisine synonyms and keep remaining words for text match.
  let remaining = normalized;
  for (const [phrase, cuisine] of CUISINE_SYNONYMS) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, "g");
    if (pattern.test(remaining)) {
      matchedCuisines.add(cuisine);
      remaining = remaining.replace(pattern, " ").replace(/\s+/g, " ").trim();
    }
  }

  const extraTokens = remaining
    .split(" ")
    .filter((tok) => tok.length >= 2);

  return {
    effectiveCuisine: explicitCuisine,
    textQuery: trimmed,
    matchedCuisines,
    extraTokens,
  };
}

function queryVariants(raw: string): string[] {
  const q = raw.trim().toLowerCase();
  if (!q) return [];
  const variants = new Set([q]);
  if (q.length > 3 && q.endsWith("es")) variants.add(q.slice(0, -2));
  if (q.length > 3 && q.endsWith("s")) variants.add(q.slice(0, -1));
  return [...variants];
}

function matchesText(haystack: string, variants: string[]): boolean {
  const lower = haystack.toLowerCase();
  return variants.some((v) => lower.includes(v));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }
  return sorted[mid];
}

function buildNotFoundHints(query: string, cityRestaurants: CatalogRestaurant[]): string[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !/^\d+$/.test(w));

  const overlapping = cityRestaurants
    .filter((r) => {
      const lower = r.name.toLowerCase();
      return words.some((w) => lower.includes(w));
    })
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 3)
    .map((r) => r.name);

  if (overlapping.length > 0) return overlapping;

  return [...cityRestaurants]
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 3)
    .map((r) => r.name);
}

interface MatchOptions {
  profile: Profile;
  mergedAllergens: string[];
  query?: string;
  matchedCuisines: Set<string>;
  extraTokens: string[];
  cuisine?: string;
  veg_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  include_closed: boolean;
}

function findMatchingDishes(
  cityRestaurants: CatalogRestaurant[],
  dishesByRestaurant: Map<string, CatalogDish[]>,
  opts: MatchOptions,
): Array<{ restaurant: CatalogRestaurant; dishes: CatalogDish[] }> {
  const qVars = opts.query ? queryVariants(opts.query) : [];
  const cuisineLower = opts.cuisine?.trim().toLowerCase();
  const hasMixedQuery = qVars.length > 0;
  const results: Array<{ restaurant: CatalogRestaurant; dishes: CatalogDish[] }> = [];

  for (const r of cityRestaurants) {
    if (!opts.include_closed && !r.is_open) continue;
    if (cuisineLower && r.cuisine.toLowerCase() !== cuisineLower) continue;
    if (opts.min_rating !== undefined && r.rating < opts.min_rating) continue;

    const restMatchesQuery = hasMixedQuery && matchesText(r.name, qVars);
    const restMatchesQueryCuisine =
      hasMixedQuery &&
      (matchesText(r.cuisine, qVars) || opts.matchedCuisines.has(r.cuisine));
    const list = dishesByRestaurant.get(r.id) ?? [];
    const matched: CatalogDish[] = [];

    for (const d of list) {
      // Profile diet and allergens always apply; request args can only tighten.
      if (!dietAllows(opts.profile.diet, d)) continue;
      if (opts.veg_only && !dietAllows("veg", d)) continue;
      if (allergenConflicts(opts.mergedAllergens, d).length > 0) continue;

      if (hasMixedQuery) {
        const dishMatchesFull = matchesText(d.name, qVars);
        const dishMatchesToken =
          opts.extraTokens.length > 0 &&
          opts.extraTokens.some((tok) => matchesText(d.name, queryVariants(tok)));
        if (!restMatchesQuery && !restMatchesQueryCuisine && !dishMatchesFull && !dishMatchesToken) {
          continue;
        }
      }

      if (opts.max_price !== undefined && d.price > opts.max_price) continue;
      if (opts.min_spice !== undefined && d.spice_level < opts.min_spice) continue;
      if (opts.max_spice !== undefined && d.spice_level > opts.max_spice) continue;
      if (
        opts.max_eta_minutes !== undefined &&
        etaMinutes(d.prep_minutes, opts.profile, r) > opts.max_eta_minutes
      ) {
        continue;
      }

      matched.push(d);
    }

    if (matched.length > 0) {
      results.push({ restaurant: r, dishes: matched });
    }
  }

  return results;
}

function countDishes(
  matches: Array<{ restaurant: CatalogRestaurant; dishes: CatalogDish[] }>,
): number {
  return matches.reduce((sum, entry) => sum + entry.dishes.length, 0);
}

/** Pure filter used by both DB-backed search and unit tests. */
export function filterCatalog(
  profile: Profile,
  allRestaurants: CatalogRestaurant[],
  allDishes: CatalogDish[],
  input: Partial<SearchRestaurantsInput>,
): SearchRestaurantsOutput {
  const userCity = normaliseCity(profile.city);
  const cityRestaurants = allRestaurants.filter(
    (r) => userCity !== null && normaliseCity(r.city) === userCity,
  );

  const dishesByRestaurant = new Map<string, CatalogDish[]>();
  for (const d of allDishes) {
    const bucket = dishesByRestaurant.get(d.restaurant_id);
    if (bucket) bucket.push(d);
    else dishesByRestaurant.set(d.restaurant_id, [d]);
  }

  const mergedAllergens = normaliseAllergenList([
    ...profile.allergens,
    ...(input.exclude_allergens ?? []),
  ]);

  const explicitCuisine = input.cuisine ? mapCuisine(input.cuisine) : undefined;
  const maxPrice =
    input.max_price !== undefined && input.max_price > 0 ? input.max_price : undefined;
  const minRating = input.min_rating !== undefined ? clamp(input.min_rating, 0, 5) : undefined;
  const maxEta =
    input.max_eta_minutes !== undefined && input.max_eta_minutes > 0
      ? Math.min(240, input.max_eta_minutes)
      : undefined;
  const minSpice = input.min_spice !== undefined ? clamp(input.min_spice, 1, 5) : undefined;
  const maxSpice = input.max_spice !== undefined ? clamp(input.max_spice, 1, 5) : undefined;

  // Unknown explicit cuisine returns empty results with valid-cuisine suggestions instead of a schema error.
  if (input.cuisine && explicitCuisine === null) {
    return {
      restaurants: [],
      applied_constraints: {
        city: profile.city,
        diet: profile.diet,
        allergens: mergedAllergens,
        include_closed: input.include_closed ?? false,
        ...(input.query ? { query: input.query } : {}),
        cuisine: input.cuisine,
        ...(input.veg_only !== undefined ? { veg_only: input.veg_only } : {}),
        ...(maxPrice !== undefined ? { max_price: maxPrice } : {}),
        ...(minRating !== undefined ? { min_rating: minRating } : {}),
        ...(maxEta !== undefined ? { max_eta_minutes: maxEta } : {}),
        ...(minSpice !== undefined ? { min_spice: minSpice } : {}),
        ...(maxSpice !== undefined ? { max_spice: maxSpice } : {}),
      },
      relaxation_suggestions: [
        {
          filter: "cuisine",
          label: `Valid cuisines are: ${CUISINES.join(", ")}`,
          matching_dishes: countDishes(
            findMatchingDishes(cityRestaurants, dishesByRestaurant, {
              profile,
              mergedAllergens,
              matchedCuisines: new Set(),
              extraTokens: [],
              veg_only: input.veg_only,
              max_price: maxPrice,
              min_rating: minRating,
              max_eta_minutes: maxEta,
              min_spice: minSpice,
              max_spice: maxSpice,
              include_closed: input.include_closed ?? false,
            }),
          ),
        },
      ],
    };
  }

  // Restaurant-name lookup: digit (all dataset names end in a number) or matching restaurant name.
  // Skips cuisine-synonym expansion so "Dosa House 41" never pulls in unrelated South Indian spots.
  let scopedRestaurants = cityRestaurants;
  let isRestaurantNameQuery = false;
  if (input.query) {
    const normalizedQuery = normalizeSpaces(input.query);
    const qVars = queryVariants(normalizedQuery);
    const exactCityMatches = cityRestaurants.filter(
      (r) => normalizeSpaces(r.name) === normalizedQuery,
    );
    const matchesAnyRestaurantExactly = allRestaurants.some(
      (r) => normalizeSpaces(r.name) === normalizedQuery,
    );
    isRestaurantNameQuery =
      /\d/.test(normalizedQuery) ||
      exactCityMatches.length > 0 ||
      matchesAnyRestaurantExactly;

    if (isRestaurantNameQuery) {
      const matchingCityRestaurants =
        exactCityMatches.length > 0
          ? exactCityMatches
          : cityRestaurants.filter((r) => matchesText(normalizeSpaces(r.name), qVars));

      if (matchingCityRestaurants.length === 0) {
        return {
          restaurants: [],
          applied_constraints: {
            city: profile.city,
            diet: profile.diet,
            allergens: mergedAllergens,
            include_closed: input.include_closed ?? false,
            query: input.query,
            ...(explicitCuisine ? { cuisine: explicitCuisine } : {}),
            ...(input.veg_only !== undefined ? { veg_only: input.veg_only } : {}),
            ...(maxPrice !== undefined ? { max_price: maxPrice } : {}),
            ...(minRating !== undefined ? { min_rating: minRating } : {}),
            ...(maxEta !== undefined ? { max_eta_minutes: maxEta } : {}),
            ...(minSpice !== undefined ? { min_spice: minSpice } : {}),
            ...(maxSpice !== undefined ? { max_spice: maxSpice } : {}),
          },
          not_found_hint: buildNotFoundHints(input.query, cityRestaurants),
        };
      }

      scopedRestaurants = matchingCityRestaurants;
    }
  }

  const resolved: ResolvedQuery = isRestaurantNameQuery
    ? {
        effectiveCuisine: explicitCuisine ?? undefined,
        textQuery: undefined,
        matchedCuisines: new Set(),
        extraTokens: [],
      }
    : resolveQuery(input.query, explicitCuisine ?? undefined);

  const appliedConstraints: SearchRestaurantsOutput["applied_constraints"] = {
    city: profile.city,
    diet: profile.diet,
    allergens: mergedAllergens,
    include_closed: input.include_closed ?? false,
    ...(input.query ? { query: input.query } : {}),
    ...(resolved.effectiveCuisine ? { cuisine: resolved.effectiveCuisine } : {}),
    ...(input.veg_only !== undefined ? { veg_only: input.veg_only } : {}),
    ...(maxPrice !== undefined ? { max_price: maxPrice } : {}),
    ...(minRating !== undefined ? { min_rating: minRating } : {}),
    ...(maxEta !== undefined ? { max_eta_minutes: maxEta } : {}),
    ...(minSpice !== undefined ? { min_spice: minSpice } : {}),
    ...(maxSpice !== undefined ? { max_spice: maxSpice } : {}),
  };

  const opts: MatchOptions = {
    profile,
    mergedAllergens,
    query: resolved.textQuery,
    matchedCuisines: resolved.matchedCuisines,
    extraTokens: resolved.extraTokens,
    cuisine: resolved.effectiveCuisine,
    veg_only: input.veg_only,
    max_price: maxPrice,
    min_rating: minRating,
    max_eta_minutes: maxEta,
    min_spice: minSpice,
    max_spice: maxSpice,
    include_closed: input.include_closed ?? false,
  };

  const matched = findMatchingDishes(scopedRestaurants, dishesByRestaurant, opts);

  if (matched.length === 0) {
    const relaxations: NonNullable<SearchRestaurantsOutput["relaxation_suggestions"]> = [];
    const checks: Array<{ key: keyof MatchOptions; filter: string; label: string }> = [
      {
        key: "cuisine",
        filter: "cuisine",
        label: `drop cuisine filter (${resolved.effectiveCuisine})`,
      },
      { key: "max_price", filter: "max_price", label: `remove max price (₹${maxPrice})` },
      {
        key: "max_eta_minutes",
        filter: "max_eta_minutes",
        label: `remove max ETA (${maxEta} min)`,
      },
      { key: "min_spice", filter: "min_spice", label: `lower min spice (${minSpice})` },
      { key: "max_spice", filter: "max_spice", label: `raise max spice (${maxSpice})` },
      { key: "min_rating", filter: "min_rating", label: `lower min rating (${minRating})` },
      { key: "query", filter: "query", label: `broaden query ("${resolved.textQuery}")` },
    ];

    for (const c of checks) {
      if (opts[c.key] === undefined) continue;
      const relaxed = { ...opts, [c.key]: undefined };
      const count = countDishes(
        findMatchingDishes(scopedRestaurants, dishesByRestaurant, relaxed),
      );
      if (count > 0) {
        relaxations.push({ filter: c.filter, label: c.label, matching_dishes: count });
      }
    }

    return {
      restaurants: [],
      applied_constraints: appliedConstraints,
      ...(relaxations.length > 0 ? { relaxation_suggestions: relaxations } : {}),
    };
  }

  const limit = Math.min(5, Math.max(1, input.limit ?? 3));
  const fullQueryVars = resolved.textQuery ? queryVariants(resolved.textQuery) : [];

  const formatted = matched
    .map(({ restaurant, dishes }) => {
      const rankedDishes = [...dishes].sort((a, b) => {
        if (fullQueryVars.length > 0) {
          const aExact = matchesText(a.name, fullQueryVars) ? 1 : 0;
          const bExact = matchesText(b.name, fullQueryVars) ? 1 : 0;
          if (bExact !== aExact) return bExact - aExact;
        }
        if (b.rating !== a.rating) return b.rating - a.rating;
        return (
          etaMinutes(a.prep_minutes, profile, restaurant) -
          etaMinutes(b.prep_minutes, profile, restaurant)
        );
      });
      const medianPrep = median(dishes.map((d) => d.prep_minutes));
      const restEta = etaMinutes(medianPrep, profile, restaurant);

      return {
        id: restaurant.id,
        name: restaurant.name,
        cuisine: restaurant.cuisine,
        rating: restaurant.rating,
        is_open: restaurant.is_open,
        eta_minutes: restEta,
        description: restaurant.description_safe,
        top_dishes: rankedDishes.slice(0, 3).map((d) => ({
          id: d.id,
          name: d.name,
          price: d.price,
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
          spice: d.spice_level,
          allergens: d.allergens,
          eta: etaMinutes(d.prep_minutes, profile, restaurant),
          rating: d.rating,
          badges: dishBadges(profile, d, restaurant),
        })),
      };
    })
    .sort((a, b) => {
      if (b.rating !== a.rating) return b.rating - a.rating;
      return a.eta_minutes - b.eta_minutes;
    })
    .slice(0, limit);

  return {
    restaurants: formatted,
    applied_constraints: appliedConstraints,
  };
}

export async function searchRestaurants(
  ctx: Ctx,
  input: SearchRestaurantsInput,
): Promise<SearchRestaurantsOutput> {
  const userCity = normaliseCity(ctx.profile.city) ?? ctx.profile.city;
  const cityRestaurants = await db
    .select({
      id: restaurantsTable.id,
      name: restaurantsTable.name,
      city: restaurantsTable.city,
      cuisine: restaurantsTable.cuisine,
      description_safe: restaurantsTable.description_safe,
      lat: restaurantsTable.lat,
      lng: restaurantsTable.lng,
      rating: restaurantsTable.rating,
      open_hours: restaurantsTable.open_hours,
      is_open: restaurantsTable.is_open,
      price_band: restaurantsTable.price_band,
    })
    .from(restaurantsTable)
    .where(eq(restaurantsTable.city, userCity));

  if (cityRestaurants.length === 0) {
    return filterCatalog(ctx.profile, [], [], input);
  }

  const restIds = cityRestaurants.map((r) => r.id);
  const cityDishes = await db
    .select({
      id: dishesTable.id,
      restaurant_id: dishesTable.restaurant_id,
      name: dishesTable.name,
      veg_type: dishesTable.veg_type,
      jain_friendly: dishesTable.jain_friendly,
      spice_level: dishesTable.spice_level,
      allergens: dishesTable.allergens,
      price: dishesTable.price,
      prep_minutes: dishesTable.prep_minutes,
      rating: dishesTable.rating,
    })
    .from(dishesTable)
    .where(inArray(dishesTable.restaurant_id, restIds));

  return filterCatalog(ctx.profile, cityRestaurants, cityDishes, input);
}

export async function getMenu(ctx: Ctx, restaurantId: string): Promise<GetMenuOutput> {
  const [restaurant] = await db
    .select({
      id: restaurantsTable.id,
      name: restaurantsTable.name,
      city: restaurantsTable.city,
      cuisine: restaurantsTable.cuisine,
      description_safe: restaurantsTable.description_safe,
      lat: restaurantsTable.lat,
      lng: restaurantsTable.lng,
      rating: restaurantsTable.rating,
      open_hours: restaurantsTable.open_hours,
      is_open: restaurantsTable.is_open,
      price_band: restaurantsTable.price_band,
    })
    .from(restaurantsTable)
    .where(eq(restaurantsTable.id, restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new ServiceError("NOT_FOUND", `Restaurant "${restaurantId}" was not found.`);
  }

  const menuDishes = await db
    .select({
      id: dishesTable.id,
      restaurant_id: dishesTable.restaurant_id,
      name: dishesTable.name,
      veg_type: dishesTable.veg_type,
      jain_friendly: dishesTable.jain_friendly,
      spice_level: dishesTable.spice_level,
      allergens: dishesTable.allergens,
      price: dishesTable.price,
      prep_minutes: dishesTable.prep_minutes,
      rating: dishesTable.rating,
    })
    .from(dishesTable)
    .where(eq(dishesTable.restaurant_id, restaurant.id));

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      open_hours: restaurant.open_hours,
      is_open: restaurant.is_open,
      price_band: restaurant.price_band,
      description: restaurant.description_safe,
    },
    dishes: menuDishes.map((d) => {
      const violations = checkDish(ctx.profile, d, restaurant);
      const allowed = violations.length === 0;
      const wrongCity = violations.find((v) => v.code === "WRONG_CITY");
      const primary = wrongCity ?? violations[0];
      return {
        id: d.id,
        name: d.name,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        spice_level: d.spice_level,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prep_minutes,
        rating: d.rating,
        eta_minutes: etaMinutes(d.prep_minutes, ctx.profile, restaurant),
        badges: dishBadges(ctx.profile, d, restaurant),
        allowed,
        ...(primary ? { blocked_code: primary.code, blocked_reason: primary.message } : {}),
      };
    }),
  };
}
