import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { CITY_CENTRES, normaliseAllergenList, normaliseCity } from "@/lib/policy";
import { setSessionCookie } from "@/server/auth/cookies";
import { createToken } from "@/server/auth/tokens";
import { db, withTransaction } from "@/server/db";
import { profiles, users } from "@/server/db/schema";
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

    const user = await withTransaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({
          email,
          password_hash: passwordHash,
          name: parsed.data.name,
        })
        .returning({ id: users.id, email: users.email, name: users.name });

      await tx.insert(profiles).values({
        user_id: created.id,
        diet: parsed.data.diet,
        allergens,
        budget: parsed.data.budget,
        city,
        address,
        lat: centre.lat,
        lng: centre.lng,
      });

      return created;
    });

    const token = await createToken(user.id, "session");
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
    return handleRouteError(err);
  }
}
