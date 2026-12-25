# Budget and dashboard alerts API

All endpoints use the HttpOnly accessToken cookie issued by POST /api/auth/login. Browser requests must include credentials. Every POST, PATCH and DELETE requires the exact configured FRONTEND_ORIGIN as the Origin header and Content-Type application/json. Send {} for deletion. Responses are not cached.

| Method | Path | Input | Success |
| --- | --- | --- | --- |
| GET | /api/budgets | Optional ?month=2023-12 | 200 overview |
| POST | /api/budgets/monthly | {"month":"2023-12","amount":"50000.00"} | 201 budget |
| POST | /api/budgets/categories | {"month":"2023-12","categoryId":"33333333-3333-4333-8333-333333333333","amount":"5000.00"} | 201 budget |
| PATCH | /api/budgets/monthly/:id | {"amount":"51000.00"} | 200 budget |
| PATCH | /api/budgets/categories/:id | {"amount":"6000.00"} | 200 budget |
| DELETE | /api/budgets/monthly/:id | {} | 200 id |
| DELETE | /api/budgets/categories/:id | {} | 200 id |

Use a budget UUID in the path. Only the category creation body takes a category UUID. Use a positive decimal string with at most 12 whole digits and two fraction digits. The month is YYYY-MM through the current Asia/Kolkata month. Only GET defaults an omitted month. Extra fields are rejected. The authenticated account supplies ownership.

Overall and category limits are independent and never roll forward. Creation requires an active expense category for category budgets. Existing archived assignments remain visible and editable. Deleting a limit leaves transactions, categories and other limits intact.

## Overview example

```json
{
  "status": "success",
  "data": {
    "month": "2023-12",
    "currency": "INR",
    "totalExpenses": "35000.00",
    "categoryBudgetCount": 1,
    "exceededCategoryBudgetCount": 1,
    "alerts": [{
      "id": "CATEGORY_BUDGET:22222222-2222-4222-8222-222222222222:EXCEEDED",
      "budgetId": "22222222-2222-4222-8222-222222222222",
      "budgetType": "CATEGORY_BUDGET",
      "categoryId": "33333333-3333-4333-8333-333333333333",
      "categoryName": "Shopping", "month": "2023-12", "severity": "CRITICAL",
      "status": "EXCEEDED", "title": "Shopping - Budget exceeded",
      "message": "Spending is above the monthly limit.",
      "amount": "5000.00", "spent": "5500.00", "remaining": "-500.00",
      "utilization": "110.00", "exceededAmount": "500.00"
    }],
    "overallBudget": {
      "id": "11111111-1111-4111-8111-111111111111",
      "amount": "50000.00", "spent": "35000.00", "remaining": "15000.00",
      "utilization": "70.00", "status": "ON_TRACK"
    },
    "categoryBudgets": [{
      "id": "22222222-2222-4222-8222-222222222222",
      "categoryId": "33333333-3333-4333-8333-333333333333",
      "categoryName": "Shopping", "categoryIcon": "shopping-cart", "categoryColor": "#087956",
      "isArchived": false, "amount": "5000.00", "spent": "5500.00", "remaining": "-500.00",
      "utilization": "110.00", "status": "EXCEEDED"
    }]
  }
}
```

GET /api/dashboard?month=2023-12 returns the same overview under data.budget for its selected month. Both endpoints return an alerts array, empty when there are no active alerts. Each budget produces at most one alert. Its ID combines budgetType, budgetId and status. MONTHLY_BUDGET omits categoryId and categoryName. Only EXCEEDED includes exceededAmount. LIMIT_REACHED and EXCEEDED are CRITICAL, followed by APPROACHING_LIMIT as WARNING. Alerts are calculated at read time and have no read state or creation timestamp.

An absent overallBudget is null. No category limits yields an empty categoryBudgets array. Icons and colors may be null. totalExpenses includes all monthly expenses by transactionDate, even unbudgeted and archived categories. The month starts inclusively and ends before the first day of the next month. Each category uses only its own expenses. Income is excluded.

Use the returned status for labels and colors. ON_TRACK means below 80%, APPROACHING_LIMIT means at least 80% and below 100%, LIMIT_REACHED means exactly 100%, and EXCEEDED means above 100%. Status uses exact amounts. Utilization is a rounded percent string and can display 100.00 on either side of the threshold. Cap only the visual bar. Remaining can be negative.

## Write responses and errors

POST and PATCH return configuration only. Monthly responses omit categoryId. Refresh the overview after budget or transaction changes, including both months when moving a transaction.

```json
{"status":"success","data":{"budget":{"id":"22222222-2222-4222-8222-222222222222","month":"2023-12","categoryId":"33333333-3333-4333-8333-333333333333","amount":"6000.00"}}}
```

DELETE returns the removed budget ID.

```json
{"status":"success","data":{"id":"22222222-2222-4222-8222-222222222222"}}
```

A zero amount returns HTTP 400.

```json
{"status":"error","message":"Invalid budget request","errors":{"amount":["Amount must be positive"]}}
```

Errors use status and message, with optional errors mapping field names or request to arrays of messages. Expect 400 for invalid input or unavailable categories, 401 for missing or invalid sessions, 403 for an untrusted or missing Origin, 404 for unknown or inaccessible budgets, 409 for duplicates or write conflicts, 415 for non-JSON writes and 500 for unexpected failures.

## Postman walkthrough

1. Use a disposable test account on a test server. Set baseUrl to the API origin. Set the collection Origin header to the configured frontend origin. Choose raw JSON for writes.
2. POST {{baseUrl}}/api/auth/login with the account email and password. Keep Postman's cookie jar enabled and use the same API host throughout.
3. GET {{baseUrl}}/api/categories?type=EXPENSE and copy an active category ID. Replace the example IDs with actual returned IDs.
4. GET the selected month, then POST each budget and record data.budget.id separately. Repeat a POST to verify 409.
5. PATCH each limit, GET the overview and check the changed amount. Try a zero amount to verify the validation response.
6. DELETE only the test budgets with {} and GET again. Spending remains unchanged. Clear the cookie jar to verify 401 on GET.

