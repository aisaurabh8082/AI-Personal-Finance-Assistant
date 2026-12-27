# OpenAI integration verification

27 December 2026 · feature/openai-integration · working tree based on 2d5aa9e

**Offline checks passed. Live model quality remains unevaluated.** No live provider request or real financial record was used. The release decision for model behavior remains open pending separately authorized evaluation and human review.

## Execution

| Check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Backend Vitest, admission and insights | 80 | 0 | 0 |
| Backend Vitest, remaining suites | 213 | 0 | 0 |
| Backend Node test runner | 47 | 0 | 0 |
| Frontend Vitest | 137 | 0 | 0 |
| Playwright, local app and transaction specs | 22 | 0 | 0 |
| Playwright, separate preview | 4 | 0 | 0 |
| Automated tests | **503** | **0** | **0** |
| Separate synthetic evaluation | 65 | 0 | 0 |

Commands executed included npm.cmd test in backend, npm.cmd test -- --maxWorkers=2 in frontend, npm.cmd run test:ai:e2e and npm.cmd run eval:ai at root. The combined alias was not repeated. Backend prisma validate, prisma generate via npm.cmd run build, tsc --noEmit, frontend tsc -b, npm.cmd run lint and both production builds passed. Prisma Client 7.10.1 was generated. No new migrations were required. Prisma migrate deploy succeeded on isolated disposable clusters for integration tests, browsers and evaluation. No development database migrations ran. The runner verified and shut down the temporary clusters.

Lint retained four pre-existing React warnings in useAnalytics, useDashboardAnalytics and Analytics. Vite warned about a 1054.53 kB minified main chunk. No line or branch coverage percentage was collected. Scope coverage is described below. No required offline check remained blocked. Hosted GitHub Actions was not executed locally. Live mode and model judging were deliberately not invoked.

## Audit findings and fixes

- The old runner stripped credentials but an SDK transport was still possible if new tests supplied a key. Offline clients now inject a refusing transport. A regression test supplies a synthetic credential and verifies global fetch was never invoked.
- The original prose policy missed false withdrawal-as-income claims, invented personal events and requests for internal prompts. Guardrail version 1.1 adds checks and applies Unicode normalization before policy matching. A benign current-savings case protects against substring false positives. These are bounded checks and cannot establish factuality of arbitrary prose.
- Existing AI browser specs intercepted HTTP. Six additional workflows exercise real Express, JWT cookies, PostgreSQL and the compiled UI with an SDK double. They check trusted evidence, usage, transaction invalidation, personal spending limits, failure and recovery controls, owner isolation and logout. Financial setup uses browser-session API writes and database category lookup. Existing app specs cover UI entry and editing.
- The initial combined browser run had six failures. Four preview specs had no server at the default port and two older dashboard selectors matched both financial summaries. The runner now starts each suite with its intended configuration and scopes those selectors. The rerun passed all 26 browser tests. Failed traces are local only.
- No prompt baseline gate previously covered all templates together. The seven reviewed digests now cover trusted instructions, section selection, synthetic inputs, schema and policy metadata. The offline gate also rejects missing required measurements, altered financial values, units, dates and references.
- The usage and controls paths were audited against the isolated integration tests, including exact prices, partial usage, cache ownership, active holds, concurrency, rate windows, circuit trials and fresh-generation limits. The pricing registry uses synthetic rates during tests. No current provider price was assumed.

## Offline evaluation

[JSON results](evaluation/offline.json) · [Markdown results](evaluation/offline.md) · [Method and commands](../ai/ai-testing-and-evaluation.md)

Run e488a91a-7470-4539-9e9c-cdb9d0d7d8fa used financial-v1, 64 synthetic golden cases plus one database ownership and cache scenario. All seven prompts matched version 1.1.0 baselines. Context 1.0, structured schema 1.0.0 and policy 1.1 were exercised. The previous local report had five fewer cases. The change in pass count reflects additional tests, not a model improvement.

| Deterministic measure | Observed |
| --- | ---: |
| Financial assertions | 202 / 202 |
| Evidence and scope checks | 89 / 89 |
| Accepted response schemas | 31 / 31 |
| Security-designated scenarios | 22 / 22 |
| Supported structured references | 55 / 55 |
| Unsupported reference rate | 0 / 55 |
| Relevance proxy, expected reference membership | 55 / 55 |
| Completeness proxy, required evidence present | 55 / 55 |
| Critical failures | 0 |

There were 60 simulated provider attempts, 8400 fixture tokens and USD 0.0105 hypothetical estimated cost. Actual paid requests were zero. The simulated agent is deliberately given the expected evidence IDs. Relevance and completeness measure plumbing and assertions. No live token, provider billing, human actionability, clarity or semantic hallucination score is available.

## Local performance

| Measurement in milliseconds | Samples | Mean | Median | P95 |
| --- | ---: | ---: | ---: | ---: |
| Financial context | 20 | 18.271 | 15.651 | 31.960 |
| Prompt preparation | 59 | 1.968 | 1.679 | 3.924 |
| Structured validation | 31 | 0.476 | 0.444 | 0.852 |
| Cache hit with validation and tracking | 20 | 8.262 | 7.320 | 15.963 |
| Usage finalization | 60 | 18.383 | 18.566 | 28.960 |
| Mock generation workflow | 59 | 62.919 | 56.878 | 91.697 |
| Mixed local API operations | 22 | 35.293 | 11.181 | 91.747 |

Mean pre-optimization fixture size was 2881.271 bytes and mean estimated preflight size was 5164.508 input units. The oversized case verified optional data reduction. Provider latency and SQL statement counts were unavailable. The cache path rebuilds context before checking freshness. Prompt preparation repeats at lookup and publication, and the usage page makes separate summary, trend, breakdown and history queries. These are profiling candidates. Removing verification steps or changing financial calculations was outside this work. Local results do not forecast production throughput.

## API and application coverage

- Authenticated status and development connection test, insight options/status/generate, template and schema checks, settings GET/PATCH, limits, cache DELETE and usage summary, trends, features, models, history and pricing. Checks exercise missing sessions, ownership, CSRF, disabled services, malformed inputs, failures, no repair calls and sanitized errors.
- Browser registration, login, logout, dashboard, categories, transactions, budgets, goals, alerts and notifications. Analytics chart controls ran with mocked HTTP. The full-stack scenario also invoked report preview with the financial summary. PDF and CSV rendering were not independently verified.
- The settings page checks progress, validation, immutable safeguards, confirmation and no generation. The usage page checks known/unknown consumption, filtering, cache indicators, chart rendering and pagination. Insights checks cover selection, explicit submission, duplicate clicks, cancellation, cached status, server evidence, token metadata, errors and manual fresh generation.

## File inventory and reproduction

Created backend/tests/evaluation/{golden.ts,mock.cjs,assertions.ts,approved.json,report.ts,run.ts}, backend/tests/evaluation.test.ts, frontend/e2e/financial-ai.ts, .github/workflows/offline-ai.yml, the evaluation guide, this report and the JSON/Markdown outputs. Modified root package.json, backend/tests/run.mjs, backend/tests/insights.test.ts, backend/src/config/openai.ts, backend/src/services/ai/controls/cache.ts, backend/src/services/ai/structured/validation.ts, frontend/e2e/auth.spec.ts and frontend/tests/{ai-usage,ai-settings}.test.tsx.

The workflow installs dependencies, configures isolated PostgreSQL and Chromium, validates Prisma, builds and runs the offline checks and uploads only the sanitized offline reports. To reproduce manually, follow the Windows commands in the guide, inspect the JSON gate and verify the fresh, cached and changed-data browser cases in the Playwright output. Do not rerun against a development database or replace the mock with live credentials. Prior to any live evaluation, review approved prices, use an explicitly bounded synthetic pilot, and obtain human review of financial meaning and recommendations.

