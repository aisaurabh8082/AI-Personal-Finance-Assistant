# Dashboard API

`GET /api/dashboard?month=2024-02` reads the authenticated account using its
existing accessToken cookie. Omit month to use the current month in Asia/Kolkata.
Month must be a single YYYY-MM value with a positive year and cannot be in the
future. Unsupported parameters, including userId, return HTTP 400. The request
body is ignored. Missing, invalid or stale credentials return HTTP 401.
Responses use Cache-Control no-store.

HTTP 200 returns `{ "status": "success", "data": ... }`. The data object contains
the following fields.

| Field | Meaning |
| --- | --- |
| month | Resolved YYYY-MM |
| budget | Always null until budget support is implemented |
| summary.totalBalance | All recorded income minus all recorded expenses, including entries after the selected month |
| summary.monthlyIncome, summary.monthlyExpenses | Positive magnitudes for the selected month |
| summary.netSavings | Monthly income minus monthly expenses |
| summary.savingsRate | Net savings divided by monthly income times 100, or null for zero income |
| cashFlow | Six ascending { month, income, expenses } entries ending at month, with zeros for gaps |
| spendingBreakdown | { category, amount, percentage } per expense category, descending by amount then ascending by category ID |
| recentTransactions | Up to five { id, description, category, type, amount, transactionDate } entries for the month, newest date first, then creation time and ID descending |

Category contains id, name, icon and color. Icon and color can be null. Archived
categories retain historical spending. Type is INCOME or EXPENSE. Transaction
dates are YYYY-MM-DD. Both lists are empty when there are no matching rows.

Amounts are decimal strings with two fractional digits, including "0.00".
Percentages are strings in percentage points, rounded half up to two places.
For example, "25.00" means 25%. A negative savings rate indicates spending above
income. Category percentages divide each expense subtotal by monthly expenses
and round independently, so their sum can differ slightly from 100%.

## Query design

All reads share one repeatable-read snapshot. PostgreSQL computes the signed
lifetime balance, grouped monthly totals and category subtotals. Date filters
include the first calendar day and exclude the first day of the next month.
UTC boundaries preserve date-only values. The application fills missing months,
computes rates with Prisma Decimal and limits the recent query to five rows.
The query count does not grow with category or transaction count.

Run `npm test` from backend to exercise the endpoint using temporary PostgreSQL.
Run `npm run build` to regenerate Prisma Client and compile TypeScript.
