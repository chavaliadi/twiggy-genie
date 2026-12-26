import { withCtx } from "@/server/auth/request";
import { fail, ok } from "@/server/http";
import { SearchRestaurantsInputSchema } from "@/server/schemas";
import { searchRestaurants } from "@/server/services/catalog";

function parseNumber(val: string | null): number | undefined {
  if (val === null || val.trim() === "") return undefined;
  return Number(val);
}

function parseBoolean(val: string | null): boolean | undefined {
  if (val === null || val.trim() === "") return undefined;
  if (val === "true" || val === "1") return true;
  if (val === "false" || val === "0") return false;
  return undefined;
}

export const GET = withCtx(async (req, ctx) => {
  const sp = new URL(req.url).searchParams;
  const excludeParams = sp.getAll("exclude_allergens").flatMap((s) =>
    s
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );

  const raw = {
    query: sp.get("query") ?? undefined,
    cuisine: sp.get("cuisine") ?? undefined,
    veg_only: parseBoolean(sp.get("veg_only")),
    max_price: parseNumber(sp.get("max_price")),
    min_rating: parseNumber(sp.get("min_rating")),
    max_eta_minutes: parseNumber(sp.get("max_eta_minutes")),
    min_spice: parseNumber(sp.get("min_spice")),
    max_spice: parseNumber(sp.get("max_spice")),
    exclude_allergens: excludeParams,
    include_closed: parseBoolean(sp.get("include_closed")) ?? false,
    limit: parseNumber(sp.get("limit")) ?? 10,
  };

  const parsed = SearchRestaurantsInputSchema.safeParse(raw);
  if (!parsed.success) {
    return fail("VALIDATION_ERROR", "Invalid search parameters.", 400, parsed.error.issues);
  }

  const result = await searchRestaurants(ctx, parsed.data);
  return ok(result);
});
