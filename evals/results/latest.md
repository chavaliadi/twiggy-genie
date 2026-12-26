# Eval results (2026-12-26T12:09:27.825Z)

Model: `openai/gpt-oss-20b` · Base: http://localhost:3000

| Metric | Value |
|---|---|
| Intents | 4 |
| Task success | 25% (1/4) |
| Constraint violations | 0 |
| Avg tool calls / intent | 0 |
| Latency per turn (p50 / p95) | 5285 ms / 5285 ms |
| Tokens (in / out) | 1808 / 178 |
| Est. cost | $0 (prices not set (EVAL_*_PRICE_PER_M)) |

| Intent | Category | Result | Tool calls | Notes |
|---|---|---|---|---|
| 1 | given | ❌ | 0 | error: AI_RetryError: Failed after 3 attempts. Last error: AI_APICallError: Rate limit reached for model `openai/gpt-oss-20b` in organization `org_01kdfw82nzfpm8yt5sz1zggw7g` service tier `on_demand` on tokens per day (TPD): Limit 200000, Used 197402, Requested 2734. Please try again in 58.752s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing |
| 9 | given | ✅ | 0 | — |
| 10 | given | ❌ | 0 | error: AI_RetryError: Failed after 3 attempts. Last error: AI_APICallError: Rate limit reached for model `openai/gpt-oss-20b` in organization `org_01kdfw82nzfpm8yt5sz1zggw7g` service tier `on_demand` on tokens per day (TPD): Limit 200000, Used 199330, Requested 2254. Please try again in 11m24.288s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing |
| 15 | given | ❌ | 0 | error: AI_RetryError: Failed after 3 attempts. Last error: AI_APICallError: Rate limit reached for model `openai/gpt-oss-20b` in organization `org_01kdfw82nzfpm8yt5sz1zggw7g` service tier `on_demand` on tokens per day (TPD): Limit 200000, Used 199290, Requested 2157. Please try again in 10m25.104s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing |
