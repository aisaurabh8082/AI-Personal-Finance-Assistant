# Financial Insights API

Task 6 connects authenticated reporting data to the existing structured AI service. The routes are available in all environments. No model runs at startup, on login, on either GET or on a normal dashboard read.

## Architecture and lifecycle

```mermaid
flowchart TD
  A[Session cookie and trusted JSON POST] --> R[Per-account minute and day limits]
  R --> V[Strict analytics validation and availability]
  V --> L[Per-account and process concurrency slots]
  L --> C[Task 3 financial context and data quality]
  C --> D{Relevant evidence available?}
  D -->|No| S[SYSTEM guidance, no provider call]
  D -->|Yes| T[Task 4 template, optimizer and evidence IDs]
  T --> G[Task 2 generateStructured and Task 5 registered schema]
  G --> P[Configured Responses client with store false]
  P --> B[Completion check, Zod, evidence resolution and financial rules]
  B --> N[Normalized AI result]
  B -->|Invalid| E[Sanitized error, no repair]
  N --> F[Release slot in finally]
  E --> F
  S --> F
```

The internal entry point is generateFinancialInsights(userId, request, { signal }). The router uses the ID verified by the existing HTTP-only JWT cookie middleware. Only backend code can supply the AbortSignal. A disconnected client triggers cancellation. Database reads already in progress may finish before the slot is released. Cancellation cannot undo a request already received by the provider.

## Endpoints

All routes use Cache-Control no-store. Responses have an outer status of success with data or error with code and message. Existing authentication, CSRF, malformed JSON and body-size middleware may omit code.

### GET /api/ai/insights/status

Local checks only. No database or model request. Example when the provider is configured but the separate structured budget is absent

```json
{"status":"success","data":{"enabled":true,"configured":true,"available":false,"reason":"AI_STRUCTURED_NOT_CONFIGURED","connectivityVerified":false}}
```

Availability requires OPENAI_ENABLED=true, valid key and model settings, an approved model and OPENAI_STRUCTURED_MAX_OUTPUT_TOKENS between 1600 and 4096 inclusive. Never send those settings from the browser. Local checks cannot verify live credentials, model access, quota or network connectivity. Restart after environment edits. Leave the structured budget blank to disable dispatch. See [setup](openai-setup.md) and [structured responses](structured-ai-responses.md).

### GET /api/ai/insights/options

Returns templates, periods, defaultTemplate, defaultPeriod and custom. The default is COMPREHENSIVE_INSIGHTS for this_month. Other templates are FINANCIAL_OVERVIEW, SPENDING_ANALYSIS, BUDGET_ANALYSIS, SAVINGS_ANALYSIS, FINANCIAL_GOALS and SPENDING_ANOMALIES. Other periods are last_month, last_3_months, last_6_months, this_year, last_year and custom.

### POST /api/ai/insights/generate

This is the only generation route. Send application/json with the configured frontend Origin and the session cookie. Maximum body size is 2 KiB. Send {} for defaults or a flat selection such as

```json
{"template":"SAVINGS_ANALYSIS","period":"custom","startDate":"2024-01-01","endDate":"2024-01-31"}
```

Custom dates are inclusive YYYY-MM-DD in Asia/Kolkata, ordered, no later than today and only allowed together with custom. The shared validator has no maximum span. Insights caps a request at 366 inclusive days to bound analytics processing and reserves year one for historical lookback. Output uses startInclusive and endExclusive. Unknown fields, query overrides, groupBy, financial data, IDs, credentials, instructions, models, schemas and token limits are rejected.

## Result contract

Both success modes return HTTP 200 with data.requestId, status, source, providerRequestMade, provider, model, templateId, templateVersion, schemaVersion, contextSchemaVersion, reportingPeriod, goalSnapshotDate, generatedAt, financialSummary, dataQuality, summary, insights, recommendations, dataLimitations, disclaimer and end-to-end durationMs. Usage is present only when supplied by the provider. Amounts are INR decimal strings. A missing rate is null. A goal snapshot is current and independent of a historical selection. Only goal and comprehensive requests expose its date. The backend supplies a fixed educational disclaimer.

Generated success excerpt using synthetic values

```json
{
  "status":"success",
  "data":{
    "status":"GENERATED","source":"AI","providerRequestMade":true,
    "templateId":"SAVINGS_ANALYSIS","templateVersion":"1.1.0",
    "schemaVersion":"1.0.0","contextSchemaVersion":"1.0",
    "financialSummary":{"totalIncome":"0.00","totalExpenses":"350.00","netSavings":"-350.00","savingsRate":null},
    "summary":"Review finances.",
    "insights":[{
      "category":"SAVINGS","severity":"WARNING","priority":1,
      "title":"Review spending","description":"Expenses exceed income.",
      "recommendation":"Review flexible costs.",
      "evidenceIds":["summary.netSavings"],
      "evidence":[{"id":"summary.netSavings","metric":"netSavings","label":"Net savings","value":"-350.00","unit":"INR","scope":{"reportingPeriod":{"startInclusive":"2024-01-01","endExclusive":"2024-02-01"}}}]
    }],
    "recommendations":["Review flexible costs."],
    "usage":{"inputTokens":90,"outputTokens":50,"totalTokens":140}
  }
}
```

Insufficient-data excerpt

```json
{"status":"success","data":{"status":"INSUFFICIENT_DATA","source":"SYSTEM","providerRequestMade":false,"provider":null,"model":null,"insights":[],"recommendations":["Set an overall or category budget for the selected period."],"dataLimitations":["Set an overall or category budget for the selected period."]}}
```

Overview and savings require activity. Spending requires expenses. Budgets require an overall or category budget. Goals require a nonarchived goal. Anomaly analysis requires at least one confirmed recurring pattern or qualifying anomaly with supporting history. Comprehensive review accepts activity, budgets or goals. Missing comparison history alone does not block a review. Optional service failures are flagged separately from missing records. A previous range overlapping the selection is unavailable for comparison. Essential summary failures return an error.

## Evidence, privacy and cost

The [context builder](financial-context-builder.md) scopes every read to the authenticated account. [Prompt preparation](financial-prompt-engineering.md) separates trusted instructions from sanitized JSON. The final optimized input and evidence map are built together. Only server-resolved references can supply authoritative amounts, percentages and scopes. Unknown IDs, contradictory deterministic claims, incomplete output and refusals cannot become partial results. Language checks cannot establish every claim's correctness. Treat prose as untrusted plain text. Aggregated financial data still leaves the server when generation is requested. No tools, mutations, persistent history, usage table or response cache are added.

### Evidence and validation diagnostics

The Responses schema limits evidence IDs to the list built from the final optimized input. The comprehensive prompt includes the permitted categories for each ID. The server resolves the references again before returning any result.

Money must be exact to the paise. Equivalent decimal representations are normalized to two places. The server checks savings and budget balances before dispatch. Savings rates, expense ratios and budget utilization must match the calculated percentage after both values are rounded to two decimal places using half-up rounding. A difference of one displayed hundredth fails. With zero income, income-based rates must be null. Budget direction follows the exact remaining amount even when utilization rounds to 100%.

For a failed response, locate the backend `ai_failure` event by request ID. Check `validationStage`, `validationRule`, `fieldPath`, `mismatchCategory`, types and prompt/schema versions. Schema failures report the issue count and the first issue's path. Semantic checks stop at the first violation. Only safe, resolved evidence IDs may appear. Unknown IDs, amounts and response text are omitted. A validation rejection can still incur usage. Do not automatically regenerate.

| Environment variable | Default | Scope |
| --- | ---: | --- |
| AI_INSIGHTS_PER_MINUTE | 3 | Per account, 60-second window |
| AI_INSIGHTS_PER_DAY | 20 | Per account, 24-hour window |
| AI_INSIGHTS_CONCURRENCY | 5 | Concurrent workflows per process |

One workflow per account can run at a time. The minute and day windows count authenticated POST attempts reaching each limiter, including invalid or insufficient requests. These limits are in memory and reset at restart. Separate instances do not share them. OPENAI_TIMEOUT_MS applies to each SDK attempt. OPENAI_MAX_RETRIES defaults to zero. Configured transient retries may consume additional tokens. No automatic prompt repair or regeneration occurs. Server logs correlate the workflow and provider attempt by request ID. Logs include template version, status, durations, sanitized errors and reported usage where available. They exclude financial context, prompts, recommendations and credentials.

## Errors

Example HTTP 429 response with a Retry-After header in seconds

```json
{"status":"error","code":"AI_INSIGHTS_BUSY","message":"An insight request is already running for this account."}
```

| HTTP | Codes or meaning |
| --- | --- |
| 400 | AI_INSIGHTS_INVALID_REQUEST or malformed JSON |
| 401, 403, 413, 415 | Missing session, untrusted origin, oversized body or invalid media type |
| 408, 504 | AI_CANCELLED or AI_TIMEOUT |
| 422 | AI_REFUSAL |
| 429 | AI_INSIGHTS_MINUTE_LIMIT, AI_INSIGHTS_DAY_LIMIT, AI_INSIGHTS_BUSY, AI_INSIGHTS_CAPACITY or upstream AI_RATE_LIMITED |
| 502 | AI_INVALID_API_KEY, AI_MODEL_UNAVAILABLE, AI_NETWORK_ERROR, AI_PROVIDER_ERROR, AI_SCHEMA_INVALID, AI_UNKNOWN_EVIDENCE, AI_BUSINESS_RULE, AI_OUTPUT_LIMIT, AI_INVALID_JSON, AI_EMPTY_RESPONSE or AI_INCOMPLETE_RESPONSE |
| 503 | AI_DISABLED, AI_NOT_CONFIGURED, AI_STRUCTURED_NOT_CONFIGURED, AI_UNSUPPORTED_STRUCTURED_MODEL, AI_INSUFFICIENT_QUOTA, AI_CONTEXT_FAILED, AI_PROMPT_FAILED or AI_PROMPT_TOO_LARGE |

## PowerShell verification and Task 7

Use a synthetic local account. Follow the [login instructions](openai-setup.md#start-and-authenticate) to create $base, $session and $headers. Skip the connection test. These checks are free.

```powershell
$url = "$base/ai/insights"
(Invoke-RestMethod "$url/status" -WebSession $session).data
(Invoke-RestMethod "$url/options" -WebSession $session).data
```

Only run this next command when intentionally authorizing a potentially paid request. A missing or invalid structured budget returns 503 before financial reads.

```powershell
$body = @{ template = 'FINANCIAL_OVERVIEW'; period = 'this_month' } | ConvertTo-Json
$result = Invoke-RestMethod "$url/generate" -Method Post -WebSession $session -Headers $headers -ContentType 'application/json' -Body $body
$result.data | Select-Object status,source,providerRequestMade,durationMs
```

For fully offline verification use npm.cmd test in backend. The isolated suite mocks OpenAI. In Task 7, React can load status and options with credentials included, submit only on explicit user action, disable duplicate submissions, render evidence by unit and scope, distinguish SYSTEM guidance from AI insights and honor Retry-After. Do not automatically retry a potentially paid request or display raw HTML.
