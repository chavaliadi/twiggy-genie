# Partial live eval results

Date: 2026-12-27
Model: `openai/gpt-oss-120b`
Base URL: `https://twiggy-genie-three-green.vercel.app`
Delay: `EVAL_DELAY_MS=6000`
Pricing used: $0.33 per million input tokens and $0.71 per million output tokens, [Groq GPT OSS 120B pricing](https://console.groq.com/docs/model/openai/gpt-oss-120b)

The required `--set given --limit 25` run was attempted but stopped after Groq rejected intents 18 and 19 for its 200,000 token daily limit. IDs 1–17 reached a verdict, ID 18 and 19 hit the quota error, and IDs 20–25 were not run. The runner only writes its JSON summary at the end, so tool counts, turn latency, token totals, cost, and full transcripts were not saved.

| Metric | Partial result |
|---|---:|
| Intents reaching a verdict | 17 of 25 |
| Task success | 10 of 17 (58.8%) |
| Reported constraint violations | 0 |
| Network fetch failures | IDs 4, 8, 12 |
| Failed checks without saved detail | IDs 9, 10, 15, 16 |
| Quota failures | IDs 18, 19 |
| Not run | IDs 20–25 |
| Avg tool calls, p50/p95 latency, tokens, estimated cost | Not captured |

The successful and failed verdicts among IDs 1–17 were: pass 1, 2, 3, 5, 6, 7, 11, 13, 14, 17; fail 4, 8, 9, 10, 12, 15, 16. Failures 4, 8, and 12 were network fetch errors. The runner printed no failed check details for 9, 10, 15, or 16, and it did not persist the transcript before the quota stop.
