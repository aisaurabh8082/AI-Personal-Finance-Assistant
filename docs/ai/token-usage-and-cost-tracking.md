# AI usage and estimated costs

## Deployment

From the repository root in PowerShell, review the target DATABASE_URL locally and inspect pending migrations before deploying. Deploy applies all pending migrations. The application needs the three new tables before generation can proceed.

```powershell
Set-Location backend
node_modules/.bin/prisma.cmd migrate status
node_modules/.bin/prisma.cmd migrate deploy
node_modules/.bin/prisma.cmd generate
```

The additive migration `20261226000000_ai_usage` creates only AI tables, indexes and foreign keys. No backfill, reset, automatic generation or historical cost recalculation occurs. UTC is stored in millisecond timestamp columns with explicit UTC defaults. The PostgreSQL adapter sends UTC calendar components. Reports convert to Asia/Kolkata using explicit UTC interpretation.

## What gets recorded

* `ai_requests` holds one UUID per logical generation with its authenticated owner, provider, requested model, feature, registered template and schema versions, timing, status and safe error code. Connection tests are separate. Accepted insight requests that stop for insufficient data or fail preflight have no provider attempts. Authentication, invalid HTTP payloads and middleware limits are outside the generation boundary.
* `ai_attempts` records each dispatch, actual model, response ID when supplied, usage, timing, status, decimal estimates and the applied pricing and exchange snapshot. The SDK reports input tokens consumed by instructions and context, output tokens generated, and total tokens. Cached reads are part of input. Reasoning can be part of output. Neither breakdown increases totals. Unknown values stay null and actual zero counts stay zero. Prompt size approximations used in context engineering never populate usage.
* `ai_prices` holds exact provider and model versions with UTC validity windows. The administrative writer serializes edits and rejects overlapping windows. Restrict write access to trusted operators. There is no HTTP pricing editor.

The shared text and structured paths persist a pending request and attempt before dispatch. SDK retries are disabled. OPENAI_MAX_RETRIES defaults to zero. A configured temporary retry records the prior outcome and creates a new numbered attempt. Provider metadata is captured before refusal, incomplete output, JSON, Zod and financial evidence checks. A failed validation can have a real cost. There is no paid repair step.

The final attempt and logical outcome commit together. Unique request and attempt number pairs, unique provider and response ID pairs and pending-only transitions prevent duplicate accounting. If writing fails, generation stops with AI_TRACKING_FAILED. A final write conflict or outage can leave pending rows. Monitor usage_write_failed events by request ID and attempt number. History flags pending requests older than one hour for review. Compare timestamps, IDs and provider records before any authorized correction. Preserve unknown values without evidence. Never replay to reconcile. Attempt counts include durable dispatch reservations when a crash makes transmission uncertain. A timeout or cancellation does not establish zero charges.

Only operational data is retained. No request text, financial records, model output, sessions, keys or raw provider errors are stored in these tables. Records have no automatic expiration. The user foreign key follows the existing restrictive deletion policy. An authorized erasure workflow must remove that user's request records before deleting the user. Their attempts cascade. Shared prices remain.

## Configure pricing

No rates ship with the migration. Use verified rates for the exact returned model and your applicable standard text tier. With a returned model, the requested alias is never used for pricing. Without a returned model, the requested identifier must match exactly. Nondefault tiers and cache writes remain unpriced. Do not register a flat price for a model with unsupported dimensions such as variable context bands. There is no tax or discount adjustment.

Prepare a private JSON file with these fields. Replace placeholders with verified values. All prices are decimal strings in USD per million tokens. Dates are ISO UTC instants. Optional fields are cached, ends and the entire exchange object. Use finite windows to simplify version changes. The FX date must be at or before starts.

```json
{
  "provider": "openai",
  "model": "<exact-model>",
  "version": "<unique-version>",
  "source": "<verified-source>",
  "starts": "<UTC-start-inclusive>",
  "ends": "<UTC-end-exclusive>",
  "input": "<standard-input-rate>",
  "cached": "<cached-input-rate>",
  "output": "<output-rate>",
  "exchange": {"rate":"<INR-per-USD>", "source":"<FX-source>", "date":"<UTC-effective-date>"}
}
```

From backend run `node_modules/.bin/tsx.cmd src/scripts/ai-price.ts C:\private\price.json`. Use the existing server environment. Never put credentials in sources. To replace an open-ended window, have the database administrator close it at the new start under a registry write lock before importing the next version. Do not modify stored snapshots. Without FX, only USD is estimated.

## Synthetic calculation and record

The following arithmetic uses test-only numbers. It makes no pricing claim. For 3 input tokens including 2 cached, 1 output including 1 reasoning, and illustrative rates 1, 0.5 and 2, the components are

```text
standard = (3 - 2) × 1 / 1000000 = 0.000001 USD
cached   = 2 × 0.5 / 1000000     = 0.000001 USD
output   = 1 × 2 / 1000000       = 0.000002 USD
estimate = 0.000004 USD
```

At a synthetic exchange rate of 80 the estimate would be 0.00032 INR. Prisma Decimal arithmetic uses 60 significant digits. USD storage has 18 fractional places and INR has 26. Aggregation precedes display formatting. Missing cached details prevent estimation when positive input could have different rates. Missing input, output or required rates also prevent a complete estimate. Provider invoices remain authoritative.

Example history excerpt for a retry with incomplete cost coverage

```json
{
  "feature":"SAVINGS_ANALYSIS", "status":"success", "costUsd":null,
  "attempts":[
    {"number":1,"status":"timeout","totalTokens":null,"costUsd":null},
    {"number":2,"status":"success","inputTokens":3,"cachedInputTokens":2,"outputTokens":1,"reasoningTokens":1,"totalTokens":4,"costUsd":"0.000004"}
  ]
}
```

## Read API

Authenticated GET under `/api/ai/usage/` returns `{status:"success",data:...}` with no-store caching. The account always comes from the session cookie. All reads are generation-free.

| Path | Data |
| --- | --- |
| summary | Metrics object for the selected period |
| trends | Ordered metrics by IST day or month with empty buckets filled |
| features | Metrics by registered template ID or feature |
| models | Metrics by provider and requested model, keeping retries together |
| history | total, page, pageSize and rows with ordered attempts, actual models and stale flags |
| pricing | Active shared rate metadata without sources, secrets or account billing. No query parameters |

Use period=today, last_7_days, this_month (default), last_month, last_3_months, this_year or custom. Custom requires inclusive startDate and endDate in YYYY-MM-DD through today, starting in 1900 or later, up to 3660 days. Use groupBy=day or month. Filters feature, model and status are exact matches. History uses page=1 and pageSize=10 by default, maximum 50, sorted by creation time then UUID descending. Example `GET /api/ai/usage/history?period=last_7_days&feature=connection-test&status=timeout&page=1&pageSize=10`.

Statuses include pending, success, insufficient, rejected, provider_failure, timeout, cancelled, refusal, incomplete, validation, evidence and unknown. Logical successRate is successes divided by successes plus failures. attemptSuccessRate is successful finalized attempts divided by all finalized attempts, including validation outcomes. Empty denominators return null. Average and discrete P95 use recorded logical service durations in milliseconds. Request creation determines the period for all retries.

Known usage requires input, output and total on every attempt. Unknown usage counts logical requests with any incomplete attempt. Requests without attempts are outside both counts. Token totals include available values per field. Estimated cost totals sum known attempt amounts as decimal strings. costCoverage is priced attempts divided by attempts. converted counts INR estimates. Empty buckets have zero consumption. Buckets with only unknown attempts retain nulls. History and AI Insights estimatedCostUsd require complete attempt pricing.

## Manual verification

1. Run `npm.cmd test` in backend for isolated migrations and synthetic provider tests. Run the frontend suite and `node_modules/.bin/playwright.cmd test --config playwright.insights.config.ts` in frontend. Browser fixtures intercept API requests.
2. Visit /ai-usage while signed out, then sign in. Check empty history, date filters, daily and monthly charts, pagination and expandable attempts. Verify requests carry no user ID and generate no POST.
3. Use the mocked AI Insights result to inspect generation details and the View AI Usage link. Inspect mock screenshots for [desktop](screenshots/usage-mock-1440.png) and [mobile](screenshots/usage-mock-390.png). A live generation can incur charges and requires separate approval.

## File map

Backend changes cover prisma/schema.prisma, its migration, src/services/ai/usage/{repository,tracking,pricing,analytics}.ts, ai.service.ts, types.ts, errors.ts, openai-provider.ts, insights/service.ts, openai-connection.service.ts, src/scripts/ai-price.ts, AI, usage and insights routes, tests/run.mjs and the AI, AI service, structured, insights and usage tests.

Frontend changes cover AppRoutes, DashboardLayout, finance formatting, AIUsage, ai-usage.css, AIInsightsControls, AIInsightsResults, both AI services, the insights and usage tests, usage fixture, Playwright configuration and ai-usage.spec.ts.

