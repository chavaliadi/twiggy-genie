import { eq } from "drizzle-orm";
import { CITY_CENTRES, normaliseAllergenList, normaliseCity } from "@/lib/policy";
import { withCtx } from "@/server/auth/request";
import { db } from "@/server/db";
import { profiles } from "@/server/db/schema";
import { fail, ok, parseBody } from "@/server/http";
import { ProfileUpdateInputSchema } from "@/server/schemas";
import { getProfile } from "@/server/services/profile";

export const GET = withCtx(async (_req, ctx) => {
  return ok(await getProfile(ctx));
});

export const PUT = withCtx(async (req, ctx) => {
  const parsed = await parseBody(req, ProfileUpdateInputSchema);
  if ("error" in parsed) return parsed.error;

  const city = normaliseCity(parsed.data.city);
  if (!city) {
    return fail(
      "VALIDATION_ERROR",
      `Unknown city "${parsed.data.city}". Supported cities: ${Object.keys(CITY_CENTRES).join(", ")}.`,
      400,
    );
  }

  const allergens = normaliseAllergenList(parsed.data.allergens);
  const centre = CITY_CENTRES[city];

  await db
    .update(profiles)
    .set({
      diet: parsed.data.diet,
      allergens,
      budget: parsed.data.budget,
      city,
      address: parsed.data.address,
      lat: centre.lat,
      lng: centre.lng,
    })
    .where(eq(profiles.user_id, ctx.userId));

  return ok({
    diet: parsed.data.diet,
    allergens,
    budget: parsed.data.budget,
    city,
    address: parsed.data.address,
  });
});
