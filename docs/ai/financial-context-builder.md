# Financial context builder

Context engineering here means selecting the facts needed for a reporting question, giving those facts explicit dates and units, and bounding the amount of detail. The builder returns validated data only. It has no SDK dependency, model request, prompt, shared cache or persistent record.

## Backend use

```ts
import { buildFinancialContext } from './ai/context/financial-context';

const context = await buildFinancialContext(authenticatedUserId, {
  period: 'custom', startDate: '2023-03-01', endDate: '2023-03-10',
}, { topCategories: 3, maxBytes: 8000 });
```

Call from a trusted backend service with the ID set by authentication. Never forward a client-supplied owner or options. A future prompt builder can consume the typed object after checking dataQuality, reportingPeriod and financialGoals.snapshotDate. Use the returned totals directly. Never infer totals from a shortened list or treat missing evidence as a recommendation.

## Sources and timing

1. The analytics validator accepts this_month, last_month, last_3_months, last_6_months, this_year, last_year and custom. Custom dates are inclusive YYYY-MM-DD business dates through today in Asia/Kolkata. The context adapter binds the validated end date and passes a start-inclusive, end-exclusive range to every period reader. Completed preset periods stop at the next calendar boundary.
2. getSummary supplies the essential totals. getCategories ranks spending by amount with ID tie-breaking internally. previousRange and compareValues reuse the existing comparison rules with one prior summary read. A zero prior period with hasComparisonHistory false provides no evidence for a trend.
3. advancedForRange supplies spending patterns, newest-first monthly trends, savings consistency, recurring patterns, anomalies and the spending-concentration rule. Detection can look back six months before the selected start. Recurring history indicates at least three distinct expense months, not confirmation of any particular pattern. Anomaly history means at least one selected expense had five earlier same-category observations.
4. budgetForRange supplies monthly budget totals for budgeted months. Its actualExpenses can therefore differ from financialSummary.totalExpenses. A single owner-filtered category-month query clips spending to the selected dates and reuses budgetMetrics and budgetAlerts. Partial months compare selected spending with full configured limits. Missing overall budgets produce null. Category alerts accompany individual category rows.
5. The goal summary covers nonarchived goals. The active list is ordered by deadline then internal ID and includes required monthly savings from the existing goal view. The allocation shortfall and balances are current even for historical reports. These independent service reads do not form one database-wide snapshot.

## Privacy and normalization

The [Zod schema](../../backend/src/services/ai/context/schema.ts) is the output allowlist. Nested objects strip extra fields. Category labels such as C1 are assigned within one context and must not be matched across requests. User-entered names, descriptions, notes, account details, credentials, database IDs and rule prose are excluded. The detector can use descriptions internally without returning them. The preview requires an authenticated cookie, uses no-store and is limited to ten attempts per account per minute per process. Avoid logging the object or copying private previews into shared tools.

Amounts are INR Decimal strings with two fractional digits. Percentages are numbers on a 0–100 scale that can be negative or exceed 100. Savings-rate changes are percentage points. A zero amount is measured, null is unavailable or undefined, and an empty list means no returned items. Check omitted counts, omittedSections and unavailableSections before interpreting an empty or null field. Failed optional reads are flagged and their data is null. advancedAnalytics represents the related patterns, health, recurring, anomalies and insights together. A failed essential read raises CONTEXT_UNAVAILABLE. Invalid queries and options raise CONTEXT_INVALID_REQUEST.

## Context size

The options topCategories, categoryBudgets, activeGoals, recurringExpenses, spendingAnomalies and ruleBasedInsights default to five each. historicalTrendPoints defaults to twelve and also limits overall budget alerts. Set a count to zero to omit those entries. The default maxBytes is 16,000 compact UTF-8 bytes excluding the HTTP envelope.

Category budgets prioritize utilization, recurring patterns prioritize occurrence count then cost, anomalies prioritize absolute difference, and alerts prioritize severity then recency. Stable source ordering or internal keys break ties. The builder applies count caps, then shortens lists in order of insights, trends, alerts, recurring expenses, anomalies, category budgets, active goals and top categories. Further pressure removes health, spending patterns and comparison in that order. The financial summary and available budget and goal totals remain intact. CONTEXT_TOO_LARGE means the retained core cannot fit.

originalBytes measures the sanitized object before in-memory reduction, after the database goal limit. serializedBytes includes the final size metadata itself. approximateTokens is the ceiling of serializedBytes divided by four, a rough planning estimate only. It is unrelated to measured provider usage or billing. Output limits do not bound the work required to analyze long date ranges.

## Example sanitized JSON excerpt

Synthetic example with selected fields shown. The complete object also has generatedAt, spendingAnalysis, financialComparison, budgetAnalysis, recurringExpenses, spendingAnomalies, financialHealth, ruleBasedInsights and dataQuality.

```json
{
  "schemaVersion": "1.0",
  "currency": "INR",
  "timezone": "Asia/Kolkata",
  "reportingPeriod": {
    "period": "custom",
    "startInclusive": "2023-03-01",
    "endExclusive": "2023-03-11",
    "partial": false
  },
  "financialSummary": {
    "totalIncome": "1000.01",
    "totalExpenses": "2006.02",
    "netSavings": "-1006.01",
    "savingsRate": -100.6,
    "expenseToIncomeRatio": 200.6,
    "incomeTransactionCount": 1,
    "expenseTransactionCount": 7,
    "totalTransactionCount": 8
  },
  "financialGoals": { "snapshotDate": "2026-12-26", "activeGoals": 1 }
}
```

## Manual verification in PowerShell

Use a local test account and follow the [startup and login instructions](openai-setup.md#start-and-authenticate) to create $base and $session with NODE_ENV set to development. OpenAI can stay disabled. Skip the paid connection test.

```powershell
$url = "$base/ai/context/preview"
$r = Invoke-RestMethod "${url}?period=this_month" -WebSession $session
$r.data.dataQuality
$past = Invoke-RestMethod "${url}?period=custom&startDate=2023-03-01&endDate=2023-03-10" -WebSession $session
$past.data.reportingPeriod
$past.data.financialGoals.snapshotDate
```

Check the March 11 exclusive boundary, current goal snapshot, local totals and absence of names and identifiers. Expect 401 without the session, 403 outside development and 400 for extra query fields or invalid dates. Run npm.cmd test in backend for synthetic isolated PostgreSQL tests. No development database reset or OpenAI access is needed.
