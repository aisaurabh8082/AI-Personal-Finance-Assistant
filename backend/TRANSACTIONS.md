# Transaction API

Use the existing login endpoint in Postman and keep its HTTP-only cookie in the cookie jar. Set baseUrl to the API origin and use the configured frontend URL as the Origin header on writes. Send Content-Type application/json for all writes, including DELETE. Use a test account and actual category IDs from GET /api/categories. Requests never need a user ID. Authenticated responses use Cache-Control: no-store.

| Method | Path under /api/transactions | Success |
| --- | --- | --- |
| POST | / | 201 with data.transaction |
| GET | /?month=2024-02 | 200 with date scope, data.transactions and data.pagination |
| GET | /summary?month=2024-02 | 200 with all monthly totals in data |
| GET | /:id | 200 with data.transaction |
| PATCH | /:id | 200 with the updated data.transaction |
| DELETE | /:id | 200 with data.id after permanent deletion |

## Period and history queries

Both reads default to the current Asia/Kolkata month. Use month=YYYY-MM or a pair of startDate and endDate in YYYY-MM-DD format. The range includes both calendar dates. Internally the upper boundary is the next day at midnight UTC. Invalid dates, reversed ranges, partial ranges, future dates and mixed modes return 400. Responses include either month or both startDate and endDate.

Summary accepts only the date scope. It groups the entire period by type in one database statement and uses the dashboard Decimal helper for subtraction. The list also accepts the following optional parameters. Unknown and repeated parameters return 400.

| Parameter | Contract |
| --- | --- |
| search | Trimmed case-insensitive literal substring of description, up to 150 characters. URL-encode special characters. |
| type | INCOME or EXPENSE. Omit for both. |
| categoryId | Owned UUID, including archived categories. Must match type when specified. |
| minAmount, maxAmount | Inclusive positive-magnitude bounds, from 0 through 999999999999.99, up to two decimal places. Minimum cannot exceed maximum. |
| sortBy, sortOrder | transactionDate (default) or amount, asc or desc (default). Ties use createdAt descending then UUID descending. |
| page | Positive integer starting at 1. Maximum offset (page minus 1 times limit) is 100,000 rows to bound skipped work. |
| limit | 10 (default), 25 or 50. |

Example GET request with a custom range and table filters

```text
/api/transactions?startDate=2024-02-29&endDate=2024-03-01&type=EXPENSE&search=Train%20ticket&minAmount=10.00&maxAmount=2000&sortBy=amount&sortOrder=asc&page=1&limit=25
```

Use GET /api/transactions/summary?startDate=2024-02-29&endDate=2024-03-01 for the corresponding cards. Browser navigation stores the period, direction, category, sorting and pagination. Search and amount bounds are held in memory and sent only on API requests. Avoid logging API query strings in reverse proxies.

The count and page use one ownership-scoped Prisma filter inside a repeatable-read transaction. totalRecords counts matches across all pages. totalPages is zero for no matches. Valid pages beyond the end return an empty transactions array with the requested currentPage. Separate page requests can observe intervening writes. Existing indexes support owner/date, owner/type/date and category lookups. Substring search and amount order can require scanning or sorting the scoped candidates. No new index was added without production query-plan evidence.

## Postman examples

Set expenseCategoryId to an active expense category UUID. POST {{baseUrl}}/api/transactions with this raw JSON body.

```json
{
  "type": "EXPENSE",
  "amount": "1250.50",
  "description": "Train ticket",
  "categoryId": "{{expenseCategoryId}}",
  "transactionDate": "2024-02-29",
  "notes": "Return trip"
}
```

An example 201 response follows. Save data.transaction.id as transactionId. GET {{baseUrl}}/api/transactions/{{transactionId}} returns the same envelope with status 200. IDs, category metadata and timestamps here are illustrative.

```json
{
  "status": "success",
  "data": {
    "transaction": {
      "id": "98d29528-e54c-46dc-b335-0d33ba278ce4",
      "type": "EXPENSE",
      "amount": "1250.50",
      "description": "Train ticket",
      "categoryId": "c1948750-144d-4404-b765-35bf72d31a81",
      "transactionDate": "2024-02-29",
      "notes": "Return trip",
      "createdAt": "2026-12-24T08:30:00.000Z",
      "updatedAt": "2026-12-24T08:30:00.000Z",
      "category": {
        "id": "c1948750-144d-4404-b765-35bf72d31a81",
        "name": "Transport",
        "icon": null,
        "color": null,
        "type": "EXPENSE",
        "isArchived": false
      }
    }
  }
}
```

PATCH {{baseUrl}}/api/transactions/{{transactionId}} with one or more editable fields.

```json
{"amount":"1200.25","notes":null}
```

Expect the same transaction envelope with amount "1200.25", notes null and an updated timestamp. Omitted fields are retained. To change direction, send type and a compatible categoryId together. An unchanged archived assignment remains valid. New assignments require an active category matching the owner and type. A row lock serializes edits, and a shared category lock prevents an archive from committing between validation and saving.

GET {{baseUrl}}/api/transactions/summary?month=2024-02 after this edit, assuming no other records that month, returns the following.

```json
{"status":"success","data":{"month":"2024-02","currency":"INR","totalIncome":"0.00","totalExpenses":"1200.25","netCashFlow":"-1200.25","transactionCount":1}}
```

**DELETE is permanent.** DELETE {{baseUrl}}/api/transactions/{{transactionId}} with raw JSON body `{}` removes just the owned transaction. The category remains. A second delete returns 404.

```json
{"status":"success","data":{"id":"98d29528-e54c-46dc-b335-0d33ba278ce4"}}
```

GET {{baseUrl}}/api/transactions?month=2024-02 now returns the empty list below. Populated entries have the same shape as data.transaction above.

```json
{"status":"success","data":{"month":"2024-02","transactions":[],"pagination":{"currentPage":1,"pageSize":10,"totalRecords":0,"totalPages":0,"hasNextPage":false,"hasPreviousPage":false}}}
```

## Validation and errors

Type must be INCOME or EXPENSE. Send a positive decimal string up to 999999999999.99, without signs, exponents or more than two fractional digits. Description is trimmed and must contain 1–150 characters. Notes allow 500 characters. Empty notes or PATCH null clear them. Dates are real YYYY-MM-DD calendar dates through today in Asia/Kolkata, stored as PostgreSQL DATE. IDs must be UUIDs. Unknown body fields and unsupported monthly query keys are rejected.

Errors have status "error", message and optional errors per field. Invalid input or unavailable assignments return 400. Missing, stale or invalid authentication returns 401. Untrusted origins return 403 and non-JSON writes return 415. Missing and foreign transactions return the same 404. Database write conflicts return 409. Existing rate limits remain unchanged. Unexpected errors return a generic 500.

```json
{"status":"error","message":"Transaction not found"}
```

## Backend file guide

- src/app.ts mounts src/routes/transaction.routes.ts. The router verifies the cookie and live account and registers summary before the ID route.
- src/controllers/transaction.controller.ts validates HTTP input and formats responses. src/validations/transaction.validation.ts defines strict create and partial update schemas and reuses the category type enum.
- src/services/transaction.service.ts contains scoped queries, locking, response types, date and money serialization and monthly totals. src/services/category.service.ts exports the existing safe category projection for reuse.
- src/utils/month.ts adds the Kolkata calendar date alongside the existing month helpers.
- tests/run.mjs runs tests/transactions.test.ts with Vitest and Supertest after verifying the disposable PostgreSQL cluster. Use npm test from backend. No development data is needed.

## History UI file guide

Paths below are relative to frontend.

- src/hooks/useTransactionFilters.ts restores and validates React Router parameters. Only the explicit address allowlist is persisted. Changing filters resets the page. Clearing search or all filters applies immediately. src/hooks/useDebounce.ts delays nonempty searches by 400 ms.
- src/components/TransactionFilters.tsx renders search, type, historical category, sorting, date and amount controls. Date and amount edits stay in a draft until Apply filters. Decimal bounds are compared as integer paise.
- src/components/TransactionPagination.tsx renders the record range, size selector, previous and next buttons and at most five numbered buttons.
- src/services/transaction.service.ts builds encoded API parameters and validates the returned scope and pagination. src/hooks/useTransactions.ts cancels obsolete reads and uses separate keys for the list and period totals.
- src/pages/Transactions.tsx coordinates URL changes, skeletons, results and retry actions. Empty last pages are replaced with the last valid page in browser history. src/components/TransactionDialogs.tsx passes the saved ID back so the page can report when the record is outside the visible results.
- src/styles/transactions.css adapts the toolbar, advanced form and navigation to narrow screens.
- tests/transactionIntegration.test.tsx exercises filter state and API requests. tests/categories.test.tsx and e2e/transactions.spec.ts use the paginated response in their mocks. e2e/auth.spec.ts checks the live workflow against isolated PostgreSQL, including browser navigation, deletion and reload.
