# AI caching, limits and guardrails

## Deployment

From the repository root, review the configured target and pending migrations locally. The deploy command applies **all** pending migrations. Stop old generation workers before switching versions so no old workers can bypass shared admission.

```powershell
Set-Location backend
node_modules/.bin/prisma.cmd migrate status
node_modules/.bin/prisma.cmd migrate deploy
node_modules/.bin/prisma.cmd generate
```

Migration `20261226010000_ai_controls` adds ai_cache, ai_preferences, ai_rates, ai_leases, ai_reservations and ai_circuits. The nullable ai_requests.cache_hit keeps historical rows distinct. Seven row triggers update the affected owner's AI revision and invalidate cache entries on financial writes. The migration requires PostgreSQL trigger/function privileges. It preserves previous usage, prices and financial records.

## Request flow

```mermaid
flowchart TD
  A[Cookie authentication and write protection] --> B[Validate request and count general traffic]
  B --> C[Read revision and build current financial context]
  C --> D{Sufficient evidence?}
  D -->|No| E[System guidance]
  D -->|Yes| F{Compatible unexpired cache entry?}
  F -->|Yes| G[Check revision and revalidate against current evidence]
  G --> H[New successful logical request with zero attempts]
  F -->|Miss or explicit refresh| I[Validate prompt and estimate upper bound]
  I --> J[Atomic budget, lease, circuit and attempt admission]
  J --> K[Commit before provider call]
  K --> L[Validate schema, policy and evidence]
  L --> M[Settle attempt, usage and circuit]
  M --> N{Valid and revision unchanged?}
  N -->|Yes| O[Publish if enabled and release owned lease]
  N -->|No| P[Discard result and retain usage]
```

## Caching and privacy

By default each account can reuse validated normalized prose, ordered insight fields and evidence identifiers for 24 hours. Current evidence values, limitations and disclaimers are reconstructed on read. Raw provider responses, raw prompts and financial context are excluded. SHA-256 over recursively sorted JSON object keys preserves array order. The context digest excludes generatedAt and diagnostic byte/token counts. The cache identity also includes the authenticated user, template, resolved period, model, provider, input/output configuration and prompt, context, schema and guardrail versions. Change the policy version in controls/cache.ts whenever safety policy changes. Rotate template and schema versions with their contracts.

Writes to transactions, categories, monthly and category budgets, financial goals, contributions and notification preferences invalidate existing cache rows and advance the revision in the same database transaction. This includes archival and withdrawals. A settings change or clear does the same. Admission, cache reads and publication fence the revision. A mutation during generation can therefore produce AI_CONTEXT_CHANGED after real consumption. The attempt remains counted. A cache hit is current as of its transactional check. Clients should re-request after later changes.

Only successful validated output is cached. The insights page preserves the original generation time and displays a separate current request cost and token count. A hit contributes zero new tokens, zero estimated USD and no provider attempt. Provider prompt caching instead concerns discounted input tokens within an actual paid attempt. Fresh generation always requires an explicit action. Expiration alone never triggers generation.

Expired entries are ineligible immediately. Each server sweeps up to 100 expired rows every minute and during insight requests. Physical deletion can lag under load or while stopped. Cache clearing only deletes the authenticated owner's cache and advances the revision. User deletion cascades preferences, counters and cached entries. Task 8 usage retention still restricts user deletion until an authorized erasure workflow removes requests. Reservations and leases follow requests. Protect database roles, disks, replicas, logs and backups as sensitive financial systems. No application-level cache encryption or browser persistence was added.

## Backend configuration

Use backend/.env.example as the reference and restart workers together with consistent settings and synchronized clocks. The following values are application controls, not model pricing or provider guarantees.

| Variables | Default and meaning |
| --- | --- |
| AI_INSIGHTS_PER_MINUTE / AI_INSIGHTS_PER_DAY | 3 / 20 general requests including cache hits |
| AI_USER_CONCURRENCY / AI_INSIGHTS_CONCURRENCY | 1 / 5 simultaneous user and app provider leases |
| AI_DAILY_GENERATIONS / AI_APP_DAILY_GENERATIONS | 20 / 2000 daily provider admissions |
| AI_DAILY_TOKENS / AI_MONTHLY_TOKENS | 50000 / 500000 personal ceiling |
| AI_APP_DAILY_TOKENS / AI_APP_MONTHLY_TOKENS | 5000000 / 50000000 shared ceiling |
| AI_MAX_INPUT_TOKENS | 16000 conservative preflight allowance |
| AI_MAX_OUTPUT_TOKENS | 4096 additional hard ceiling |
| OPENAI_STRUCTURED_MAX_OUTPUT_TOKENS | Required by existing insights configuration, 1600 through 4096 |
| AI_DAILY_USD / AI_MONTHLY_USD | Optional decimal strings, unset by default |
| AI_APP_DAILY_USD / AI_APP_MONTHLY_USD | Optional shared decimal strings, unset by default |
| AI_CACHE_HOURS | 24 by default, configurable from 1 to 168 |
| AI_CIRCUIT_FAILURES / AI_CIRCUIT_SECONDS | 5 / 60 |

The structured service already rejects output caps below 1600. Set its output limit at or below the hard ceiling. No tokenizer dependency was installed. Preflight counts UTF-8 bytes of trusted instructions, selected input and serialized Zod schema plus 512 framing units. This deliberately conservative estimate is distinct from actual provider usage and can reject requests that a model tokenizer would accept. The 16000 default accommodates schema overhead and existing templates. The context optimizer reduces optional lists and sections before rejection, without cutting JSON or altering financial calculations. Validate configured limits and actual framing for each deployed model. Only registered structured models can be used.

## Admission, reservations and reconciliation

The user preferences row serializes first-request anchored 60-second and Asia/Kolkata calendar-day request counters. Valid submitted insight requests consume general quota even on a hit. Authentication and invalid HTTP payloads are outside this counter. Day and month usage use UTC equivalents of local midnight. The development connection test retains its separate HTTP limiter and shares provider budgets and circuit admission.

A short PostgreSQL transaction locks the reservation table in SHARE ROW EXCLUSIVE mode, checks personal and shared consumption, checks leases and recent overlapping completions, admits one eligible circuit trial, and inserts the reservation, lease and pending attempt. No transaction spans the provider call. Concurrent misses recheck for a published result. Request UUIDs are lease ownership tokens. Expiration is provider timeout plus 30 seconds. Deletion always matches the owner. Expired leases do not settle unknown consumption. Shared admission favors correctness over throughput. Monitor lock waits and month-to-date aggregation latency before scaling.

Registration follows [Task 8 pricing](token-usage-and-cost-tracking.md). Configure verified exact prices for requested and returned model IDs. With spending caps enabled, missing applicable pricing blocks admission. The reservation uses estimated input at the higher applicable input price and the maximum output at full price. USD is the enforcement currency. For example, if 9000 units are reserved and the provider later reports 140 total tokens, settlement replaces the reservation with 140 actual tokens. Task 8 Decimal estimates and immutable snapshots remain authoritative for known costs. Provider model substitutions, taxes, pricing changes and unreported usage can differ from estimates. These controls cannot guarantee provider billing caps.

Active and unknown reservations count against their original periods. Missing historical token usage without a reservation blocks admission for the affected period. Unknown costs block applicable spending checks. Timeouts, cancellation, lost final writes and missing usage never imply zero charges. The same unresolved key stays blocked even after lease expiration. No scheduled paid probes or repair prompts run. Public insights and connection tests suppress automatic retries.

For reconciliation, review active rows beyond timeout and unknown reservations together with request IDs, attempt timestamps, exact model, response identifiers and authorized provider evidence. Keep the hold until proven usage or confirmed non-dispatch. An authorized database operator should lock admission as above, record verified attempt totals and applicable price snapshots, update the logical outcome, mark the reservation settled and remove only the matching lease in one audited transaction. Never fabricate zero consumption, delete usage history, or replay to investigate. There is no automatic reconciliation or user-facing override.

## Circuit and safety

```mermaid
stateDiagram-v2
  CLOSED --> OPEN: threshold, provider limit or configuration failure
  OPEN --> HALF_OPEN: cooldown elapsed and eligible user request
  HALF_OPEN --> CLOSED: responsive provider
  HALF_OPEN --> OPEN: availability failure
```

Shared provider state counts transient availability errors. Provider throttling opens immediately with a bounded Retry-After. Invalid credentials, unavailable models and quota exhaustion trigger a longer cooldown of at least five minutes. One trial owner is selected transactionally. A stale trial can be replaced after expiry by a different eligible user request. Cache hits, insufficient history and local rejections never probe the provider.

Approved templates and schema-constrained aggregate data keep instructions separate from untrusted input. Category IDs are pseudonyms. Descriptions, names, personal contact details and credential fields are excluded from the serialized allowlist. Suspicious instruction patterns are rejected. Development prompt preview omits trusted instructions. No tools or financial mutations are enabled.

Output must pass registered strict JSON, length, category, financial evidence, period, savings and business rules. Additional normalized prose checks reject sensitive credential requests, executable content, unsupported guarantees and actionable transfers. Failed output still incurs recorded consumption. Pattern checks can miss paraphrases and reject benign language. They cannot guarantee semantic truth or complete prompt-injection resistance. Displayed recommendations are educational.

## HTTP and UI

All routes use the session cookie and no-store caching. Writes require the trusted Origin and application/json, including an empty JSON object on DELETE. Examples below use synthetic limits.

| Route | Contract |
| --- | --- |
| GET /api/ai/settings | Effective settings, maximum personal ceilings, guardrails=true |
| PATCH /api/ai/settings | Partial strict object of caching, cacheHours, dailyTokens, monthlyTokens, dailyGenerations, dailyUsd, monthlyUsd. Returns effective settings. Saving invalidates the cache |
| GET /api/ai/limits/status | Daily and monthly tokens, USD, pending, unknown and generation counts plus remainingGenerations |
| DELETE /api/ai/cache | Clears only the current user's cached insights |
| POST /api/ai/insights/generate | Existing selection plus optional boolean forceRefresh |
| GET /api/ai/usage/summary | Adds hits, misses, hitRate, paid, rateBlocks, tokenBlocks, spendBlocks, inputBlocks, outputBlocks, circuitBlocks and outstanding |

Example settings patch

```json
{"caching":true,"cacheHours":12,"dailyGenerations":5,"dailyTokens":30000,"dailyUsd":"1.25"}
```

Example cache-hit response excerpt

```json
{"status":"success","data":{"status":"GENERATED","cacheHit":true,"providerRequestMade":false,"generatedAt":"2026-01-03T01:00:00Z","expiresAt":"2026-01-03T13:00:00Z","usage":{"inputTokens":0,"outputTokens":0,"totalTokens":0},"estimatedCostUsd":"0","remainingGenerations":4}}
```

The quota endpoint includes reservations in displayed usage. Daily generation allowance is personal and other limits can still block requests. Cache hit rate uses hits divided by hits plus misses, including bypasses that enter generation. Attempts count actual dispatch records. Blocked requests have no attempts. HTTP 429 indicates concurrency or quota, 409 unresolved or changed context, 422 policy failure and 503 provider or pricing unavailability. Retry-After is included when known.

## Verification and files

Run backend npm.cmd test for the disposable PostgreSQL cluster and mocked SDK. The admission suite runs separately to isolate shared circuit and budget state. Run frontend npm.cmd test -- --maxWorkers=2 and node_modules/.bin/playwright.cmd test --config playwright.insights.config.ts. The tests use synthetic data.

1. Sign out and verify the settings page redirects. Sign in and open AI Settings from Insights or Usage. Confirm caps, progress and mandatory safety status.
2. In a mock environment, submit the same selection twice. Verify a new logical ID, original time, zero new cost and one total provider attempt. Use Generate Fresh Insights explicitly.
3. Change a transaction or budget and confirm the next request misses. Clear cache in one account and verify the other account retains its own response.
4. Exercise low limits, concurrent submissions, expiration, provider failure and half-open recovery using the isolated tests. Never use live calls for routine checks.

[Desktop settings](screenshots/settings-mock-1440.png) · [Mobile settings](screenshots/settings-mock-390.png)

New backend files include src/services/ai/controls/{settings,budget,cache}.ts and the migration. Updated backend files include .env.example, prisma/schema.prisma, generated Prisma client, server.ts, AI and insight routes, ai.service, errors, openai-provider, insights request/service, structured service/validation, usage analytics/repository/tracking, tests/run.mjs and insights and usage tests.

New frontend files include AISettings.tsx, ai-settings.css, settings-fixture.ts, ai-settings.test.tsx and ai-settings.spec.ts. Updated files include AppRoutes, AIInsights, AIUsage, AIInsightsControls, AIInsightsResults, useAIInsights, both AI services and their tests, and playwright.insights.config.ts.

