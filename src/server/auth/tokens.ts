import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { apiTokens, profiles } from "@/server/db/schema";

export const SESSION_COOKIE_NAME = "twiggy_session";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export type TokenKind = "session" | "mcp" | "eval";

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function prepareToken(kind: TokenKind): {
  token: string;
  tokenHash: string;
  expiresAt: Date | null;
} {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt:
      kind === "session" ? new Date(Date.now() + SESSION_TTL_SECONDS * 1000) : null,
  };
}

export async function createToken(userId: string, kind: TokenKind): Promise<string> {
  const { token, tokenHash, expiresAt } = prepareToken(kind);

  await db.insert(apiTokens).values({
    user_id: userId,
    token_hash: tokenHash,
    kind,
    expires_at: expiresAt,
  });

  return token;
}

export async function deleteToken(raw: string): Promise<void> {
  await db.delete(apiTokens).where(eq(apiTokens.token_hash, hashToken(raw)));
}

export async function userFromToken(raw: string): Promise<Ctx | null> {
  const token = raw.trim();
  if (!token) return null;

  const now = new Date();
  const [row] = await db
    .select({
      userId: apiTokens.user_id,
      diet: profiles.diet,
      allergens: profiles.allergens,
      budget: profiles.budget,
      city: profiles.city,
      address: profiles.address,
      lat: profiles.lat,
      lng: profiles.lng,
    })
    .from(apiTokens)
    .innerJoin(profiles, eq(profiles.user_id, apiTokens.user_id))
    .where(
      and(
        eq(apiTokens.token_hash, hashToken(token)),
        or(isNull(apiTokens.expires_at), gt(apiTokens.expires_at, now)),
      ),
    )
    .limit(1);

  if (!row) return null;

  return {
    userId: row.userId,
    profile: {
      diet: row.diet,
      allergens: row.allergens,
      budget: row.budget,
      city: row.city,
      address: row.address,
      lat: row.lat,
      lng: row.lng,
    },
  };
}
