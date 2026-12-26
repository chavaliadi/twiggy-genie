# Notes

- Location coordinates (`lat`/`lng`) always use `CITY_CENTRES[city]` from `policy.ts`; user `address` is display text only (no geocoding).
- `POST /api/eval/token` returns raw `{"token":"..."}` without the `{ok,data}` wrapper per SPEC §2.1.
- `place_order` validates missing/empty `confirmation_id` as `INVALID_CONFIRMATION` (409) via `validateConfirmation()` so clients always see the policy error code.
- `search_restaurants` treats `query` as a restaurant lookup when it contains a digit or matches no dish name in the user's city, returning `not_found_hint` with up to 3 word-overlapping names (or top-rated 3 in the city).
- `drizzle-orm/neon-serverless` WebSocket `Pool` is used instead of `neon-http` so `place_order` runs inside a single interactive transaction.
- `drizzle.config.ts` loads `.env.local` first (Next.js convention) and falls back to `.env`.
