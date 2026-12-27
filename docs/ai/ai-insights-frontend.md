# AI Financial Insights frontend

The protected /ai-insights route uses the same DashboardLayout as Analytics. The shared sidebar and mobile drawer link to it. The Dashboard shortcut and Analytics link only navigate. A user must explicitly choose Generate AI Insights to submit a potentially paid request.

## UI previews

These Chromium captures use a synthetic account, financial records and mocked API responses. The model label, figures, recommendations, dates and usage are fixtures. No provider was called.

![Initial screen with synthetic availability](screenshots/insights-mock-initial.png)

[Desktop results with mocked data](screenshots/insights-mock-1440.png) · [Mobile results with mocked data](screenshots/insights-mock-390.png)

## Architecture

| Module | Responsibility |
| --- | --- |
| AppRoutes and DashboardLayout | Session protection, active navigation and mobile drawer |
| pages/AIInsights | Availability, initial screen, content and guidance |
| services/ai-insights.service | Credentialed requests, Zod response checks, safe error codes and Retry-After parsing |
| hooks/useAIInsights | Availability, options, selection, result, cancellation, cooldown and stale-response guards |
| AIInsightsFilters, CustomDates and reporting | Server-provided choices, shared Analytics date controls and India business dates |
| AIInsightsLoading and AIInsightsErrorState | Indeterminate loading, cancellation, accessible errors and manual recovery |
| AIInsightsSummary and AIInsightsResults | Verified figures, result period, system guidance, severity filters and limitations |
| AIInsightCard and AIInsightEvidence | Plain-text analysis, severity, recommendations and scoped financial evidence |
| AIInsightsUsage | Collapsible model, token counts, timestamp and request duration |

## Interaction and API contract

1. The existing session gate verifies the HTTP-only cookie. The protected subtree is keyed by user identity. Logout or a different account unmounts the hook and discards its in-memory state.
2. The hook reads GET /api/ai/insights/status and GET /api/ai/insights/options. Available describes local server configuration only. A failed check can be repeated without generating anything.
3. Choose a template and reporting period. Custom dates are inclusive, use Asia/Kolkata and must satisfy the server-provided minimum, maximum and inclusive day count. Changing a selection keeps a previous result labeled with its original period.
4. Clicking Generate AI Insights sends POST /api/ai/insights/generate through apiRequest with credentials included and application/json. The browser supplies Origin. The payload contains template, period and, for custom ranges only, startDate and endDate. No user ID, credentials in the body, financial records, system instructions, model overrides or token limits are accepted by the UI.
5. The hook locks immediately with a controller reference, disables controls and shows an indeterminate loading state. Cancel aborts the browser request and clears the active reference. Late completions are ignored. The browser timeout is 120 seconds for generation and 15 seconds for read requests. A request already sent to the provider may still incur usage.
6. A GENERATED result displays the backend summary and ranked cards. Filtering uses the original array in memory. An empty result differs from an empty filter. INSUFFICIENT_DATA shows system guidance, relevant navigation and the explicit no-provider-call message. Backend failures never produce substitute AI advice.

See the [Insights API contract](financial-insights-api.md) for backend configuration and authorization. No backend provider secret belongs in a VITE_ variable. No result history, token pricing or caching is implemented. The browser uses no-store and never writes generated data to localStorage or sessionStorage.

## Evidence and safety

The financial summary comes from the response. The shared Indian currency formatter consumes exact Decimal strings. Zero and negative figures retain their signs and missing values show Unavailable. The inclusive last displayed day is derived from the exclusive end in UTC to avoid local timezone shifts. Evidence distinguishes INR, percent, percentage points (pp), count and multiplier (×). Comparison ranges and snapshot dates come from evidence scopes. Goal allocations are savings set aside. A budget limit cannot establish a bank balance.

Generated prose is rendered through ordinary React text nodes. No HTML injection, Markdown parsing or actionable provider links are supported. Rendered recommendations may be incomplete or inaccurate. The UI preserves backend data limitations and disclaimer. Technical details show actual provider usage only where reported.

## Errors and cost controls

Authentication failures recheck the session. Display messages are selected from local sanitized text, never raw error bodies. An HTTP 429 with a readable Retry-After delay or HTTP date disables generation until the deadline. The backend exposes this header to the trusted cross-origin frontend. A missing delay creates no fabricated timer. No retry, refresh, navigation, selection change, severity filter or StrictMode effect automatically submits generation. Manual retries may use additional credits. The server remains authoritative for account limits after a reload.

## Accessibility and responsive behavior

Native labels, selects, date controls, buttons and details support keyboard interaction. The layout provides visible focus outlines. Status announcements and alerts communicate loading and failures. Severity is labeled in words as well as color. Reduced-motion preferences disable the spinner and skeleton pulse. Controls stack on small screens. Summary cards, evidence and usage details reflow independently.

## Verification in Windows PowerShell

From the repository root, run the offline checks with the existing dependencies and Chromium installed.

```powershell
Set-Location frontend
node_modules/.bin/tsc.cmd -b
npm.cmd run lint
npm.cmd test -- --maxWorkers=3
node_modules/.bin/playwright.cmd test --config playwright.insights.config.ts
npm.cmd run build
```

The dedicated Playwright configuration builds an isolated preview at 127.0.0.1 port 15176 and intercepts all API requests. It runs the Insights and Analytics charts specs. Set $env:CAPTURE_INSIGHTS = '1' before running Playwright to refresh the three synthetic screenshots. The UI spec checks 1440, 1024, 768, 390 and 320 pixel widths. The React tests use mocked fetch responses for paid actions, errors, duplicate prevention, cancellation, authentication changes and malicious text. Backend regression tests use npm.cmd test from backend with isolated PostgreSQL and mocked OpenAI.

### Manual checks

1. Start the backend and frontend using npm.cmd run dev in their respective directories. Use the configured trusted origin and a local test account.
2. Open AI Insights from the sidebar or Dashboard. In browser network tools verify only status and options are requested under the Insights API prefix. The usual session and notification reads can also run.
3. Change the period and template, try reversed custom dates, reload and navigate back. Check that no generation POST occurs. A missing structured budget should show Not configured.
4. Use the mocked Playwright preview tests to exercise paid-action UI without spending credits. Clicking Generate against a live enabled backend can consume credits and send minimized financial data to its provider.
5. In a mocked result check severity filters, dates, evidence, model details, limitations and mobile navigation. Sign out and verify no financial results remain visible.
