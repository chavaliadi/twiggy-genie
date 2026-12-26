import { clearSessionCookie } from "@/server/auth/cookies";
import { extractToken } from "@/server/auth/request";
import { deleteToken } from "@/server/auth/tokens";
import { handleRouteError, ok } from "@/server/http";

export async function POST(req: Request) {
  try {
    const raw = extractToken(req);
    if (raw) {
      await deleteToken(raw);
    }
    await clearSessionCookie();
    return ok({ logged_out: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
