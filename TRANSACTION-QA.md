# Transaction management QA · 25 December 2026

**Recommendation — ready to merge after normal review.** No outstanding failed checks or blocking defects in the tested scope. This report covers the working tree on `feature/transaction-management`. It does not certify deployment configuration or production capacity.

## Results

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Backend Vitest and Supertest | 20 | 0 | 0 |
| Backend Node test runner | 47 | 0 | 0 |
| Frontend Vitest and Testing Library | 57 | 0 | 0 |
| Playwright Chromium | 12 | 0 | 0 |
| Total unique tests | **136** | **0** | **0** |

Coverage reruns are counted once. Both application TypeScript checks, backend and frontend production builds, frontend Oxlint and git diff whitespace verification passed. Backend lint was not run because the project has no backend lint command. Application tsconfigs exclude tests. Test files ran through their respective runners.

## Findings and fixes

- The frontend accepted year 0000 while the server and PostgreSQL date policy start at 0001. The transaction schema now enforces the lower bound. A regression case covers it.
- Backend coverage previously omitted the transaction and category Vitest suites. Added the matching V8 provider and retained Node's existing coverage pass.
- The old concurrency test waited 100 ms without establishing that the competing request had reached the lock. The first replacement failed to observe the wait through pg_stat_activity. The final test polls live pg_locks for a waiter blocked by the archive transaction before committing. The pending assignment must then return 400.
- Two frontend coverage attempts each had one timeout during initial render, first in dashboard account switching and then in filter restoration. Shared Testing Library setup now allows three seconds for DOM queries instead of one. All assertions remain, including the controlled 399/400 ms debounce boundary. Normal and coverage reruns passed.

## Coverage review

| Measured suite | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Backend Vitest V8 | 79.47% | 71.88% | 79.82% | 79.68% |
| Backend Node V8 | Not reported | 92.91% | 87.22% | 87.08% |
| Frontend Vitest V8 | 81.11% | 73.96% | 80.74% | 85.09% |

Backend Vitest covers source files excluding generated Prisma code. Node reports loaded application files separately. Their denominators differ and overlap. Browser execution is outside these percentages.

- Backend Vitest line/branch coverage was 100/100% for financial-summary, transaction and category validation, authentication middleware and the transaction controller. Transaction service coverage was 95.08/90.62%, category service 90.47/66.66%. Ownership checks were verified by cross-account requests, including foreign category assignment and filtering. Coverage does not separately isolate individual ownership predicates.
- Node line/branch coverage was 98.39/91.43% for the authentication service and 100/96.30% for its controller.
- Frontend line/branch coverage was 95.45/82.60% for useTransactions, 96.22/96.34% for useTransactionFilters, 90.19/83.52% for the dialogs and 100/88.37% for the transaction API client. CategoryManager had 3.77% line coverage in jsdom and FinanceCharts had 0%. Live Chromium exercised category lifecycle and chart rendering separately. These remain component-level coverage gaps.

## Financial correctness and performance

The dedicated February 2024 account reconciled all ten specified entries against the API, dashboard and inclusive one-day summary. Income was INR 145,000.00, expenses INR 32,599.50, net flow and lifetime balance INR 112,400.50 and savings rate 77.52%. Tests also cover empty periods, equal amounts, income-only, negative cash flow, zero-income null rates, calendar transitions, changed category and direction, movement between months and deletion.

The 127-record fixture produced 13, 6 and 3 pages at limits 10, 25 and 50. Every ordered ID was compared on every page. No duplication or omissions occurred. Tests covered filtered counts, out-of-range pages, escaped wildcards and exact decimal boundaries. The list and count share an ownership-scoped filter and repeatable-read snapshot. Database search and pagination were observed in parameterized SQL. The test emits counts and elapsed times only.

| Local filtered request | Normal run | Final coverage run | SELECTs per request |
| --- | ---: | ---: | ---: |
| 10 records | 38 ms | 43 ms | 4 |
| 50 records | 33 ms | 46 ms | 4 |

Each timing is a single loopback Supertest observation including authentication. The two page sizes had the same query count, including the account lookup, count, transaction page and related categories. No per-row category reads were observed. Existing indexes cover user/date, user/type/date and category. Substring matching, amount sorting and deep offsets can still be costly. Production load testing and production query plans were not run. No performance improvement is inferred.

## Isolation, security and browser verification

The runner verified ai_finance_assistant_test, the test role, loopback host and unique temporary PostgreSQL data directory before migrations. Test credentials were generated per run. Playwright started Express with this verified environment. Random account IDs and emails isolated fixtures. Cleanup was confined to disposable test clusters. No development records or migrations were used for testing.

Tests covered all six transaction endpoints with missing, invalid and expired cookies, authenticated writes from untrusted origins, protected fields, inaccessible records, invalid ordering and pagination, and no-store financial reads. Production-mode tests checked Secure, HttpOnly and SameSite=Lax. Browser tests verified logout, expired sessions, account switching and token absence from browser storage. Injected transaction database errors returned generic 500 responses and a generic log entry. External proxy logs and production infrastructure were not inspected.

Chromium exercised registration, default categories, add/edit/delete, cancellation, archived assignments, restoration, search, date and amount filters, sort, Back/Forward, pagination correction, dashboard synchronization, reload, re-login, account isolation and recovery after a mocked 503. At 1440×900, 768×1024 and 390×844 the suite checked navigation, transaction content, summary, filters, pagination, modal overflow, focus, Tab, Escape and focus return. Browser checks also include 320 px width. Other browser engines, assistive technology and a full WCAG audit were not run.

## Task 6 files

New files

- `backend/tests/validation.test.ts` covers schema boundaries, normalization and controlled Kolkata midnight.
- `frontend/tests/transactionUtilities.test.tsx` checks timers, exact INR output, calendar rollover and query encoding.
- `frontend/tests/setup.ts` centralizes jsdom dialog shims and asynchronous query timing.
- `TRANSACTION-QA.md` records findings, evidence and limitations.

Modified files relative to the start of Task 6

- `backend/package.json`, `backend/package-lock.json` and `backend/tests/run.mjs` add Vitest coverage and run the new tests inside the guard.
- `backend/tests/transactions.test.ts` extends persistence, reconciliation, concurrency, security and SQL-count checks.
- `frontend/src/validations/transaction.ts` and `frontend/tests/transactions.test.tsx` align date validation and cover the regression.
- `frontend/tests/categories.test.tsx` and `frontend/vitest.config.ts` use the shared setup.
- `frontend/tests/transactionIntegration.test.tsx` covers pending and failed deletes, filtered edits, numbered navigation and stale requests.
- `frontend/e2e/auth.spec.ts` extends live persistence, archive, recovery, responsive and account workflows.
- `TESTING.md` documents the runners and coverage boundaries.

## Commands executed

PowerShell commands below are grouped by working directory. Failed attempts were rerun as discussed above. The root aggregate aliases were not separately rerun.

```powershell
# backend
npm.cmd install --save-dev @vitest/coverage-v8@5.1.2 --no-audit --fetch-retries=0
npm.cmd test
npm.cmd run test:coverage
node node_modules/typescript/bin/tsc --noEmit

# frontend
npm.cmd test -- --maxWorkers=1
npm.cmd run test:coverage -- --maxWorkers=1
npm.cmd run test:e2e
node node_modules/typescript/bin/tsc -b --force

# repository root
npm.cmd run build
npm.cmd --prefix frontend run lint
git diff --check
```
