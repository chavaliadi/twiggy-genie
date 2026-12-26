import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { CITY_CENTRES, normaliseAllergenList, normaliseCity } from "@/lib/policy";
import { createToken } from "@/server/auth/tokens";
import { withTransaction } from "@/server/db";
import { profiles, users } from "@/server/db/schema";
import { fail, handleRouteError, parseBody } from "@/server/http";
import { EvalTokenInputSchema } from "@/server/schemas";

export async function POST(req: Request) {
  try {
    const parsed = await parseBody(req, EvalTokenInputSchema);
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
    const email = `eval+${randomUUID()}@twiggy.test`;

    const user = await withTransaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({
          email,
          password_hash: null,
          name: "Eval User",
        })
        .returning({ id: users.id });

      await tx.insert(profiles).values({
        user_id: created.id,
        diet: parsed.data.diet,
        allergens,
        budget: parsed.data.budget,
        city,
        address: `${city} Centre`,
        lat: centre.lat,
        lng: centre.lng,
      });

      return created;
    });

    const token = await createToken(user.id, "eval");
    // SPEC §2.1: raw {"token":"..."} without the { ok, data } envelope.
    return NextResponse.json({ token }, { status: 200 });
  } catch (err) {
    return handleRouteError(err);
  }
}
