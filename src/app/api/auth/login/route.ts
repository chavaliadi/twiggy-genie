import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { setSessionCookie } from "@/server/auth/cookies";
import { createToken } from "@/server/auth/tokens";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { fail, handleRouteError, ok, parseBody } from "@/server/http";
import { LoginInputSchema } from "@/server/schemas";

export async function POST(req: Request) {
  try {
    const parsed = await parseBody(req, LoginInputSchema);
    if ("error" in parsed) return parsed.error;

    const email = parsed.data.email.trim().toLowerCase();
    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        password_hash: users.password_hash,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user || !user.password_hash) {
      return fail("UNAUTHORIZED", "Invalid email or password.", 401);
    }

    const valid = await bcrypt.compare(parsed.data.password, user.password_hash);
    if (!valid) {
      return fail("UNAUTHORIZED", "Invalid email or password.", 401);
    }

    const token = await createToken(user.id, "session");
    await setSessionCookie(token);

    return ok({
      user: { id: user.id, email: user.email, name: user.name },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
