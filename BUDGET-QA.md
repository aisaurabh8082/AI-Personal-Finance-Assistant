# Budget Management QA, Task 6

Branch `feature/budget-management`. Recommendation: ready for staging review. The final runs passed. The two initial regression failures described below were reproduced before fixing the UI and are included in the final passing count.

## Final suite results

| Suite | Executed | Passed | Failed | Skipped | Runner duration |
| --- | ---: | ---: | ---: | ---: | ---: |
| Backend Vitest and Supertest | 38 | 38 | 0 | 0 | 19.22 s |
| Backend Node test runner | 47 | 47 | 0 | 0 | 13.976 s |
| Frontend Vitest and Testing Library | 77 | 77 | 0 | 0 | 81.96 s |
| Playwright Chromium, one worker | 14 | 14 | 0 | 0 | 1.5 min |
| Total | 176 | 176 | 0 | 0 | |

Runner times exclude wrapper setup. The two Playwright budget workflows took 12.3 s and 7.1 s. The backend Vitest run included 12 budget API and calculation tests, 4 direct database tests, 15 transaction tests, 4 category tests and 3 validation tests. The Node suite included auth, finance, dashboard and calculation regressions. Browser workflows include registration, login, protected pages, logout, category management, transaction search, filtering, sorting, pagination and dashboard synchronization.

| Instrumented suite | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Backend Vitest | 85.63% | 78.81% | 85.91% | 86.22% |
| Backend Node | unavailable | 92.60% | 86.04% | 83.97% |
| Frontend Vitest | 84.34% | 78.75% | 84.21% | 87.67% |

These are separate all-files reports. They cannot be added or averaged into combined coverage. Browser coverage was not instrumented.

## Financial reconciliation

The isolated December 2023 fixture produced INR 125,000.00 income and 36,000.50 expenses. Opening balance was 0.00, savings and closing balance were 88,999.50, and savings rate was 71.20%. The dashboard and budget API agreed. The ledger included 1,400.00 in unbudgeted entertainment expenses.

| Limit | Amount | Spent | Remaining | Used | Status |
| --- | ---: | ---: | ---: | ---: | --- |
| Monthly | 45000.00 | 36000.50 | 8999.50 | 80.00% | Approaching |
| Housing | 18000.00 | 15000.00 | 3000.00 | 83.33% | Approaching |
| Groceries | 6000.00 | 4500.50 | 1499.50 | 75.01% | On track |
| Transport | 4000.00 | 1800.00 | 2200.00 | 45.00% | On track |
| Shopping | 5000.00 | 5500.00 | -500.00 | 110.00% | Exceeded |
| Healthcare | 2500.00 | 2500.00 | 0.00 | 100.00% | Reached |
| Food & Dining | 5000.00 | 3200.00 | 1800.00 | 64.00% | On track |
| Utilities | 3000.00 | 2100.00 | 900.00 | 70.00% | On track |

Seven configured categories, one exceeded, four alerts. An extra 10,000.00 shopping expense raised spending to 46,000.50, utilization to 102.22% and remaining to -1,000.50. Shopping reached 15,500.00 spent and -10,500.00 remaining. Converting the entry to income excluded it, reversing that change restored it, and deletion restored the entire initial overview. Raising the overall, Shopping, Healthcare and Housing limits in order reduced alerts from 4 to 3 to 2 to 1 to 0.

Tests covered exact thresholds before rounding, including 7,999.99 and 10,000.01 on a 10,000.00 limit. Historical tests covered leap day, year boundaries, moves between periods and categories, income exclusion, archived categories, absent limits and no carry-forward.

## Defects and measurements

- The dashboard Set Budget shortcut derived dialog visibility from the absence of an overall budget. After HTTP 409 the refreshed existing limit closed the dialog and lost entered values. Dialog visibility now follows the shortcut until dismissal or confirmed success. The regression reproduced the missing dialog before the fix and now verifies the retained amount and error.
- Switching a historical budget form to the current month issued two current-month reads, one for the bell and another for the form. The page now shares one current-month result. A mocked request-count regression observed two calls before and one after.
- With 1 and 25 category limits and one expense per category, the budget endpoint issued 5 SELECTs in both runs. The dashboard issued 8 in both. Counts include authenticated endpoint reads. The test records statement counts without query parameters. This checks query growth for those fixture sizes only. No latency or production-load claim is made.
- Reviewed owner/month and category budget indexes and transaction owner/type/date indexes. No schema changes were needed.

## Integrity, security and UI

The guarded runner verified the actual database, role, loopback address and temporary cluster directory before deploying migrations to ai_finance_assistant_test. The API and browser runs used separate disposable clusters. No development fixtures were written. The local migration status check reported four migrations and an up-to-date schema. Test environment files and screenshot output are ignored by Git.

Direct constraints covered duplicate budgets, positive amounts, first-day dates, expense-only categories, ownership, foreign keys, restricted deletion, archived history and transaction preservation. API tests covered concurrent creation, concurrent archive, invalid and expired JWTs, missing sessions, origin and JSON requirements, account isolation, protected fields, malformed input and sanitized errors. Chromium checked empty localStorage after the budget workflow. No alert persistence was added.

Chromium exercised 1440 x 900, 768 x 1024 and 390 x 844. Checks included modal focus and Escape, visible focus, progress labels, dropdown navigation, month selection, duplicate options, persisted records, historical and current alerts, retry after HTTP 503 and no false success after HTTP 403. Warning and critical alert text met the tested 4.5:1 minimum against computed backgrounds. Failure-only screenshots are enabled. Traces and video remain disabled.

Limitations: Chromium only. No full WCAG, screen-reader, cross-browser, production load or penetration audit was performed. No automated accessibility package was present. Contrast assertions sample the two alert variants, not every design token. No requested automated suite was blocked.

## Verification and files

Passed backend db:validate, Prisma migrate status, backend tsc --noEmit, frontend lint, direct Oxlint on the changed backend test, and the root build (Prisma generation, backend TypeScript, frontend TypeScript and Vite). There is no separate backend lint script.

Reproduce using the guarded package scripts from the repository root.

```sh
npm --prefix backend run test:coverage
npm --prefix frontend run test:coverage -- --maxWorkers=1
npm --prefix frontend run test:e2e
npm --prefix backend run db:validate
npm --prefix frontend run lint
npm run build
```

Task 6 changes only, excluding pre-existing branch work:

- backend/tests/budget-api.test.ts adds financial, authorization, input, transaction and query-count checks.
- frontend/tests/budgets.test.tsx adds form conflict, request sharing, notification recovery and category state regressions.
- frontend/src/pages/Budgets.tsx and frontend/src/components/BudgetDialogs.tsx fix dialog lifetime and share the current-month result.
- frontend/e2e/auth.spec.ts expands budget workflows, alert thresholds, history, responsive coverage and recovery.
- frontend/playwright.config.ts enables screenshots only on failure.
- BUDGET-QA.md records this verification.

