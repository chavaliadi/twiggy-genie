import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { CITY_CENTRES, normaliseAllergenList, normaliseCity } from "@/lib/policy";
import { prepareToken } from "@/server/auth/tokens";
import { db } from "@/server/db";
import { apiTokens, profiles, users } from "@/server/db/schema";
import { fail, handleRouteError, parseBody } from "@/server/http";
import { EvalTokenInputSchema } from "@/server/schemas";
import { OperationTimeoutError, withTimeout } from "@/server/timeout";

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
    const userId = randomUUID();
    const email = `eval+${userId}@twiggy.test`;
    const { token, tokenHash, expiresAt } = prepareToken("eval");

    await withTimeout(
      () =>
        db.batch([
          db.insert(users).values({
            id: userId,
            email,
            password_hash: null,
            name: "Eval User",
          }),
          db.insert(profiles).values({
            user_id: userId,
            diet: parsed.data.diet,
            allergens,
            budget: parsed.data.budget,
            city,
            address: `${city} Centre`,
            lat: centre.lat,
            lng: centre.lng,
          }),
          db.insert(apiTokens).values({
            id: randomUUID(),
            user_id: userId,
            token_hash: tokenHash,
            kind: "eval",
            expires_at: expiresAt,
          }),
        ]),
      10_000,
    );

    // SPEC §2.1: raw {"token":"..."} without the { ok, data } envelope.
    return NextResponse.json({ token }, { status: 200 });
  } catch (err) {
    if (err instanceof OperationTimeoutError) {
      return NextResponse.json({ error: "temporarily_unavailable" }, { status: 503 });
    }
    return handleRouteError(err);
  }
}
