# Financial Goals API

In Postman set `baseUrl` to your API origin (default `http://localhost:5000`). Sign in through the existing login endpoint and keep the accessToken cookie in the cookie jar. All calls require that cookie. For writes send `Origin` equal to the configured FRONTEND_ORIGIN and `Content-Type: application/json`, including for DELETE. Browser callers must include credentials.

## Requests

| Method | Path | Input | Success data |
|---|---|---|---|
| POST | /api/goals | Goal fields | 201, goal |
| GET | /api/goals | Optional list query | 200, goals and pagination |
| GET | /api/goals/summary | None | 200, summary fields directly |
| GET | /api/goals/:id | None | 200, goal including archived |
| PATCH | /api/goals/:id | One or more goal fields | 200, goal |
| PATCH | /api/goals/:id/pause | {} | 200, goal |
| PATCH | /api/goals/:id/resume | {} | 200, goal |
| DELETE | /api/goals/:id | {} | 200, archived goal |

IDs are UUIDs. Unknown fields and query parameters are rejected. The cookie determines ownership. Never send userId, lifecycle metadata or computed values.

### Postman examples

Send `POST {{baseUrl}}/api/goals` as raw JSON.

```json
{
  "name": "Trip",
  "description": "Train tickets",
  "category": "TRAVEL",
  "targetAmount": "24000.00",
  "targetDate": "2030-12-31",
  "priority": "HIGH"
}
```

Use a future deadline. Save data.goal.id as goalId. Try the following requests in order.

- `GET {{baseUrl}}/api/goals?search=trip&status=ACTIVE&sortBy=progress&sortOrder=desc&page=1&limit=10`
- `PATCH {{baseUrl}}/api/goals/{{goalId}}` with `{"description":null,"targetAmount":"30000.00"}`
- `PATCH {{baseUrl}}/api/goals/{{goalId}}/pause` with `{}`
- `PATCH {{baseUrl}}/api/goals/{{goalId}}/resume` with `{}`
- `GET {{baseUrl}}/api/goals/summary`
- `DELETE {{baseUrl}}/api/goals/{{goalId}}` with `{}`
- `GET {{baseUrl}}/api/goals/{{goalId}}`

Name is trimmed, nonblank and limited to 100 characters. Description is optional, nullable and limited to 500 characters. Category must be VEHICLE, PROPERTY, TRAVEL, EMERGENCY_FUND, EDUCATION, RETIREMENT, WEDDING, BUSINESS or OTHER. Priority is HIGH, MEDIUM (default) or LOW. Use positive decimal strings with at most 12 significant whole digits and two fractional digits, without signs, spaces or exponents. Use a valid YYYY-MM-DD date today or later in Asia/Kolkata. PATCH preserves omitted fields and accepts an unchanged historical date. A target may equal the net allocation but cannot fall below it.

### List query

- search trims whitespace and matches literal name substrings case-insensitively, up to 100 characters.
- category and priority use the creation enums. status accepts ACTIVE, PAUSED, COMPLETED, OVERDUE or ARCHIVED. Set includeArchived=true to include archived rows (default false).
- sortBy accepts createdAt (default), targetDate or progress. sortOrder accepts asc or desc (default). Ties use ID ascending.
- page starts at 1. limit accepts 10 (default), 25 or 50. Maximum offset is 100000. Empty pages retain counts.

## Responses

Success uses `{"status":"success","data":{...}}`. Single records use data.goal. A goal contains id, name, description, category, priority, targetAmount, targetDate, lifecycleStatus, effectiveStatus, allocatedSavings, remainingAmount, progressPercentage, monthsRemaining, requiredMonthlySavings, createdAt, updatedAt and archivedAt. Timestamps use UTC ISO strings. ArchivedAt and requiredMonthlySavings may be null. Money and percentages are two-decimal strings. No contribution history is embedded.

List data contains goals and pagination with currentPage, pageSize, totalRecords, totalPages, hasNextPage and hasPreviousPage. PostgreSQL aggregates the user's ledger, derives statuses and sorts before pagination. A repeatable-read snapshot covers counts and the bounded record fetch. The summary uses one statement independent of list filters.

Summary data contains currency (INR), totalGoals, activeGoals, completedGoals, overdueGoals, pausedGoals, totalTargetAmount, totalAllocatedSavings, totalRemainingAmount, overallProgress, totalRecordedSavings, unallocatedSavings and allocationShortfall. Archived goals are excluded. Recorded savings are all recorded income less expenses through today's business date, **not a verified bank balance**. Budget limits and allocations do not affect that figure. Unallocated savings are the positive excess over allocations. Shortfall is the positive excess of allocations over nonnegative recorded savings.

Errors use `{"status":"error","message":"...","errors":{"field":["..."]}}` with optional field errors. Codes include 400 invalid input, 401 invalid session, 403 missing or untrusted origin, 404 missing or inaccessible goal, 409 financial or lifecycle conflict, 415 non-JSON write and 500 generic server error.

## Calculation and write rules

Net allocation sums contributions less withdrawals. Negative net values raise a reconciliation conflict. Remaining amounts have a zero floor and are summed individually. Progress divides allocation by target, multiplied by 100 and rounded half up. Overall progress uses aggregate amounts, with zero for an empty portfolio. Completion compares exact amounts before rounding.

Effective status precedence is ARCHIVED, COMPLETED, PAUSED, OVERDUE, ACTIVE. A deadline today is active unless superseded. Calendar periods count from today's day of month, clamped to the destination month's last day, rounding partial months up. Today counts as one period and past dates as zero. Active monthly savings divide remaining by periods and round up to a paisa. Completed goals return 0.00, other inactive goals null.

Pause, resume and archive are idempotent. Completed goals cannot be paused. Pausing retains allocations. Archived goals are read-only.

## Allocation ledger

Use the same authenticated cookie, trusted Origin and JSON write headers listed above. In Postman, set goalId to an owned goal UUID. Use a new Idempotency-Key for each distinct write. Example requests follow.

| Method | Postman URL | Raw JSON body |
|---|---|---|
| GET | `{{baseUrl}}/api/goals/available-savings` | None |
| POST | `{{baseUrl}}/api/goals/{{goalId}}/contributions` | `{"amount":"25000.00","notes":"Car fund"}` |
| POST | `{{baseUrl}}/api/goals/{{goalId}}/withdrawals` | `{"amount":"5000.00","notes":"Release allocation"}` |
| GET | `{{baseUrl}}/api/goals/{{goalId}}/contributions?type=WITHDRAWAL&page=1&limit=10&sortOrder=desc` | None |
| DELETE | `{{baseUrl}}/api/goals/{{goalId}}` | `{}` |

Availability returns HTTP 200 with data.currency (INR), totalRecordedIncome, totalRecordedExpenses, totalRecordedSavings, totalAllocatedSavings, unallocatedSavings and allocationShortfall. The summary includes the same fields. These figures describe recorded transactions through today. A negative goal balance or an archived balance other than zero raises a reconciliation error.

POST requires amount using the target amount rules. Notes are optional strings up to 500 characters. Optionally send contributionDate for deposits or withdrawalDate for withdrawals, e.g. `"2026-12-25"`. Each defaults to today in Asia/Kolkata and must be between the goal's creation business date and today inclusive. A historical date changes ledger ordering only. Funding is checked against current savings and makes no claim about historical availability.

Successful writes return HTTP 201 with data.contribution or data.withdrawal, data.goal and data.availableSavings. Each entry includes id, goalId, type, amount, contributionDate (also used for withdrawals), notes and createdAt. Ledger entries cannot be edited or deleted.

Contributions to ACTIVE or OVERDUE goals must fit both the remaining target and current unallocated savings. Expenses can create a shortfall. This preserves allocations and blocks new deposits until funds become available. Withdrawals can release any amount up to the allocation on any unarchived goal, even during a shortfall. Every running balance must stay nonnegative. Same-day entries append in audit timestamp order, with at least one millisecond between successive timestamps on that date and UUID as the final tie-breaker.

History returns HTTP 200 with data.contributions and data.pagination using the list metadata. Optional type accepts CONTRIBUTION or WITHDRAWAL. Inclusive startDate and endDate use YYYY-MM-DD. Use the list page, limit and sortOrder rules. Ordering applies to contributionDate, createdAt and id together. Archived history remains accessible.

DELETE atomically releases any positive allocation through a dated system withdrawal before archival and returns the archived goal with zero allocation. Zero balances and repeated calls create no entries.

### Retries and concurrency

Supply the optional header `Idempotency-Key: 77cc6c8a-a69b-4af5-8389-39815f0bd9ef` on either POST. Keys use 1–128 ASCII letters, digits, dots, underscores, colons or hyphens. Persist the key before sending. After a timeout, retry the same request with the same key, including the original date omission if applicable. Successful receipts are retained with the ledger indefinitely. Replays return the original 201 snapshot even after later changes. Refresh availability for current values. Without a key, each submission is independent.

Keys are user-scoped and bound to the goal, operation, normalized two-decimal amount, supplied date or omission, and exact notes. A mismatch returns 409. Failed operations roll back both receipt and ledger. Business conflicts include errors.code[0] where applicable, such as IDEMPOTENCY_CONFLICT, INSUFFICIENT_AVAILABLE_SAVINGS, CONTRIBUTION_EXCEEDS_TARGET, INSUFFICIENT_ALLOCATED_SAVINGS, INVALID_HISTORICAL_BALANCE, GOAL_PAUSED, GOAL_COMPLETED and GOAL_ARCHIVED.

Goal and transaction writes acquire the owner's PostgreSQL user row lock first. Subsequent READ COMMITTED statements read fresh balances before writing goal, transaction, ledger or receipt rows. P2034 conflicts retry up to twice. Permanent validation failures never retry. See [storage rules](FINANCIAL-GOALS.md).

## Current goal progress and notifications

The authenticated dashboard includes financialGoals, using the current goal summary and up to four preview records. Changing the dashboard month affects its spending and budget panels only. Overdue and approaching active deadlines within 30 days rank first, then other active, paused and completed goals. Priority, date and UUID resolve ties.

GET /api/goals/notifications takes no query parameters. The normal cookie and no-store rules apply. The response contains data.alerts (current deadlines and allocation shortfall) and data.achievements (latest 20 milestone rows). The bell count covers active alerts only. Derived alerts carry stable IDs with no fabricated occurrence time. Each persisted achievement has its own ID, goalId, milestonePercentage, achievedAt, allocatedAmountAtAchievement and targetAmountAtAchievement.

A contribution or target change writes each new 25%, 50%, 75% and 100% threshold in its owner-locked transaction. Historical baseline rows have a null achievedAt and stay out of the feed. Withdrawals, reallocation, archival and idempotent retries preserve earlier records. The UI combines new thresholds per goal and starts silently on login and reload.

Deadline stages use Asia/Kolkata calendar days. MONTH covers 16–30 days, FORTNIGHT covers 8–15, WEEK covers 1–7, TODAY covers zero, and OVERDUE covers earlier dates. Only incomplete active goals qualify. The shortfall alert re-arms after a successful zero-shortfall read.

PATCH /api/settings/notifications accepts partial boolean changes to goalMilestoneNotificationsEnabled, goalMilestoneSoundEnabled, goalDeadlineNotificationsEnabled, goalDeadlineSoundEnabled and goalShortfallNotificationsEnabled. Only goalDeadlineSoundEnabled defaults to false among these five. The master sound switch and volume apply to all tones. Shortfalls use the critical sound switch. Goal and dashboard shortfall warnings remain visible even if alert delivery is disabled.
