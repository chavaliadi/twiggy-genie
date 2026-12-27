# Notes

- Location coordinates (`lat`/`lng`) always use `CITY_CENTRES[city]` from `policy.ts`; user `address` is display text only (no geocoding).
- `POST /api/eval/token` returns raw `{"token":"..."}` without the `{ok,data}` wrapper per SPEC §2.1.
- `place_order` validates missing/empty `confirmation_id` as `INVALID_CONFIRMATION` (409) via `validateConfirmation()` so clients always see the policy error code. On MCP, `McpPlaceOrderInputSchema` marks `confirmation_id` required.
- `query` is treated as a restaurant name only if it contains a digit or exactly matches a restaurant name; category words (sweet, meetha, noodles…) map to cuisines via a synonym map in `catalog.ts`.
- HTTP driver (`drizzle-orm/neon-http`) for queries, per-call WebSocket `Pool` (`withTransaction` using `drizzle-orm/neon-serverless`, ended in `finally`) for transactions, because pooled WebSockets die when Vercel freezes a function. `DbExecutor` unifies the query-builder methods shared by `Db` and `Tx` so helpers like `loadCartForUser` accept both without `any`. `fetchConnectionCache` is deprecated/ignored in `@neondatabase/serverless` v1.x (always enabled server-side).
- `drizzle.config.ts` loads `.env.local` first (Next.js convention), falls back to `.env`, and prefers `DATABASE_URL_UNPOOLED` over `DATABASE_URL`.
- `/mcp` uses `@modelcontextprotocol/sdk`'s `WebStandardStreamableHTTPServerTransport` directly (stateless, `sessionIdGenerator: undefined`, `enableJsonResponse: true`) instead of `mcp-handler`, so exact `/mcp` mounting, bearer-only auth (no cookies, 401 + `WWW-Authenticate: Bearer` before MCP processing), CORS headers, and Zod v4 `registerTool` schemas work with zero extra wrapper.
- On MCP tool errors, `structuredContent` is omitted and `${code}: ${message}` is returned in `content[0].text` so the SDK's `outputSchema` validation never rejects error responses. Inside Genie (`agent.ts` `wrapTools`), successful MCP results are unwrapped to `structuredContent` alone before returning to the LLM (avoiding duplicate `content`+`structuredContent` tokens), while `/mcp` continues returning both per spec.
- Groq free-tier limits observed during evals (Dec 2026): roughly 7–8k input tokens per minute and about 200k tokens per day per model, with a 1,000 output-token-per-minute cap observed for `qwen/qwen3.8-27b`. These caps stopped evals before 25 intents. Using `limit: 3` hints and deduplicated tool payloads reduces per-intent tool output.
- `APP_URL` must point to the production domain on Vercel (preview deployments may sit behind Vercel Authentication). Local dev uses `http://localhost:3000`.
- Default Groq model: `openai/gpt-oss-120b` (strongest live tool-calling model on this Groq account; `llama-3.3-70b-versatile` returned `model_not_found`). Fallback when `GOOGLE_GENERATIVE_AI_API_KEY` is set: `gemini-2.5-flash`. Note: fallback runs only in `runGenie()` (`generateText` throws synchronously); `/api/chat` uses `streamText()`, which does not throw synchronously on provider errors, so the unreachable fallback branch was removed from the chat route.
- AI SDK v7 notes: `convertToModelMessages()` is async; `streamText`/`generateText` use `stopWhen: stepCountIs(8)`; `generateText` exposes accumulated tool + assistant messages on `result.responseMessages` (NOT `result.response.messages`, which is deprecated metadata); `streamText` returns `result.toUIMessageStreamResponse()`; `useChat` lives in `@ai-sdk/react` and uses `DefaultChatTransport` from `ai` with `sendMessage({ text })`, `regenerate()`, and `stop()`.
- Next.js 16 `AGENTS.md` auto-generation disabled via `agentRules: false` and `experimental.agentUpgrade: false` in `next.config.ts`.

## Connecting MCP Inspector

1. Get a bearer token:
   ```bash
   curl -s -X POST http://localhost:3000/api/eval/token \
     -H "Content-Type: application/json" \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
   ```
2. Launch MCP Inspector:
   ```bash
   npx @modelcontextprotocol/inspector
   ```
3. Choose **Streamable HTTP**, set URL to `http://localhost:3000/mcp` (or `{APP_URL}/mcp`), add header `Authorization: Bearer <token>`, and click **Connect**.
