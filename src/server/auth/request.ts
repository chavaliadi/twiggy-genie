import { cookies } from "next/headers";
import type { Ctx } from "@/server/context";
import { fail, handleRouteError } from "@/server/http";
import { SESSION_COOKIE_NAME, userFromToken } from "./tokens";

function readCookieFromHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractToken(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth) {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match) {
      return match[1].trim() || null;
    }
  }
  return readCookieFromHeader(req.headers.get("cookie"), SESSION_COOKIE_NAME);
}

export async function getCtx(req: Request): Promise<Ctx | null> {
  const raw = extractToken(req);
  if (!raw) return null;
  return userFromToken(raw);
}

export async function getServerCtx(): Promise<Ctx | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;
  return userFromToken(raw);
}

export function withCtx<TContext = unknown>(
  handler: (req: Request, ctx: Ctx, routeContext: TContext) => Promise<Response>,
) {
  return async (req: Request, routeContext: TContext): Promise<Response> => {
    try {
      const ctx = await getCtx(req);
      if (!ctx) {
        return fail("UNAUTHORIZED", "Valid bearer token or session cookie is required.", 401);
      }
      return await handler(req, ctx, routeContext);
    } catch (err) {
      return handleRouteError(err);
    }
  };
}
