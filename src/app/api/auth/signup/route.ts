import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { CITY_CENTRES, normaliseAllergenList, normaliseCity } from "@/lib/policy";
import { setSessionCookie } from "@/server/auth/cookies";
import { prepareToken } from "@/server/auth/tokens";
import { db } from "@/server/db";
import { apiTokens, profiles, users } from "@/server/db/schema";
import { fail, handleRouteError, ok, parseBody } from "@/server/http";
import { SignupInputSchema } from "@/server/schemas";

export async function POST(req: Request) {
  try {
    const parsed = await parseBody(req, SignupInputSchema);
    if ("error" in parsed) return parsed.error;

    const city = normaliseCity(parsed.data.city);
    if (!city) {
      return fail(
        "VALIDATION_ERROR",
        `Unknown city "${parsed.data.city}". Supported cities: ${Object.keys(CITY_CENTRES).join(", ")}.`,
        400,
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing) {
      return fail("VALIDATION_ERROR", "An account with this email already exists.", 409);
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const allergens = normaliseAllergenList(parsed.data.allergens);
    const centre = CITY_CENTRES[city];
    const address = parsed.data.address ?? `${city} Centre`;
    const userId = randomUUID();
    const user = { id: userId, email, name: parsed.data.name };
    const { token, tokenHash, expiresAt } = prepareToken("session");

    await db.batch([
      db.insert(users).values({
        id: userId,
        email,
        password_hash: passwordHash,
        name: parsed.data.name,
      }),
      db.insert(profiles).values({
        user_id: userId,
        diet: parsed.data.diet,
        allergens,
        budget: parsed.data.budget,
        city,
        address,
        lat: centre.lat,
        lng: centre.lng,
      }),
      db.insert(apiTokens).values({
        id: randomUUID(),
        user_id: userId,
        token_hash: tokenHash,
        kind: "session",
        expires_at: expiresAt,
      }),
    ]);
    await setSessionCookie(token);

    return ok(
      {
        user,
        profile: {
          diet: parsed.data.diet,
          allergens,
          budget: parsed.data.budget,
          city,
          address,
        },
      },
      201,
    );
  } catch (err) {
    if (isUniqueViolation(err)) {
      return fail("VALIDATION_ERROR", "An account with this email already exists.", 409);
    }
    return handleRouteError(err);
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ("code" in error && error.code === "23505") return true;
  return "cause" in error && isUniqueViolation(error.cause);
}
