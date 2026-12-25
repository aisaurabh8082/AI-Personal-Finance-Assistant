# Financial Goals QA report

Run date **2026-12-25** · Branch `feature/financial-goals-management`

Windows PowerShell, Node.js 24.21.0, npm 12.2.0, Prisma 7.10.1, PostgreSQL 19.0, Vitest, Supertest, React Testing Library with jsdom, and Playwright Chromium. Tests used disposable PostgreSQL clusters. Before migrations or test writes the runner checked the database name (`ai_finance_assistant_test`), role, loopback address and physical data directory. The browser suite also verified its own Prisma connection before serving requests. Test accounts used unique dummy identities. Teardown was scoped to fixture owners and the runner's own temporary cluster. The only development database command was migration status.

## Regression scope

- All 13 routes in the goal router, plus dashboard and notification preferences. Tested creation, retrieval, partial updates, lifecycle changes, archival, history, available savings and notifications. Included validation, inaccessible and missing records, literal search, order and pagination.
- Decimal arithmetic, zero and negative savings, upward paisa rounding, month ends, leap years and Kolkata midnight. Tested each of 25%, 50%, 75% and 100% one paisa below, exactly at and one paisa above the threshold. The rounded display can read 100.00% before completion.
- Database checks for nonblank names, positive amounts, exact dates, archive consistency, lifecycle enums, foreign ownership, restrictive deletion, milestone thresholds and uniqueness, and duplicate receipt keys across distinct ledger entries.
- Real concurrent writes to one and multiple goals, double withdrawal attempts, expenses, target reductions, repeated archival, idempotent replay, rollback on invalid historical balances and changes to previously completed goals.
- Deadline boundaries at 31, 30, 16, 15, 8, 7, 1, 0 and -1 days. Completed, paused and archived exclusions, baseline suppression, multiple crossings, withdrawal and reallocation, and shortfall resolution and recurrence.
- Existing registration, login, authentication, category, transaction, dashboard, budget, budget alert, settings and financial goal suites.

## Three-goal reconciliation

Verified INR 200,000 income and 80,000 expenses. Targets were 1,000,000 for Dream Car, 300,000 for Emergency Fund and 200,000 for Travel. Initial allocations were 50,000, 30,000 and 20,000 respectively. The overall progress was 6.67% on a 1,500,000 target.

| Step | Recorded | Allocated | Available | Shortfall |
|---|---:|---:|---:|---:|
| Initial allocations | 120,000 | 100,000 | 20,000 | 0 |
| Add 15,000 to car | 120,000 | 115,000 | 5,000 | 0 |
| Reject 10,000 with HTTP 409 | 120,000 | 115,000 | 5,000 | 0 |
| Withdraw 10,000 from car | 120,000 | 105,000 | 15,000 | 0 |
| Record 25,000 expense | 95,000 | 105,000 | 0 | 10,000 |
| Archive Travel | 95,000 | 85,000 | 10,000 | 0 |

The rejected write left the ledger and receipt count unchanged. Transaction rows, dashboard balance and budget data matched their snapshots across allocation changes. Archival preserved the original Travel entry and recorded one 20,000 withdrawal. A subsequent 10,000.01 expense produced a new 0.01 shortfall.

## Security and performance

- Tested invalid and expired cookies, unauthenticated routes, missing and untrusted origins, wrong media type, invalid UUIDs, unexpected and protected fields, cross-user reads and writes, notification isolation, literal SQL-like search text, invalid sort input and generic integrity responses. A penetration test was outside this regression run.
- Counted SELECT and WITH statements for goal list, summary, notifications and dashboard with 1 and 25 goals. Counts stayed constant for each endpoint. Existing budget checks counted 5 SELECTs for budgets and 8 for dashboard with both 1 and 25 categories. Counts do not measure latency or rows scanned.
- Reviewed user/date and lifecycle indexes, composite ownership, ledger date indexes and milestone uniqueness. Preview is capped at four, recent milestones at 20 and list/history pages at 50. Active deadline alerts scale with eligible goals. Running-balance validation scans the selected goal history. No production-scale load test was performed.

## Browser, component and accessibility checks

Chromium registered and signed in a unique account, recorded income and expenses, created three goals, submitted contributions and rejected an excessive amount. Playwright forwarded the real first contribution and dropped the successful response. After reload, retrying the same request produced exactly one history entry. The workflow paused and resumed a goal, reduced its target to its exact balance, checked one completion celebration, raised the target, changed notification settings, withdrew funds, created a shortfall and archived a funded goal. After reload and login, it verified retained balances, the released allocation, historical entries, four persistent achievements, no toast replay on historical dashboard navigation and protection of /goals after logout.

Desktop 1440 × 900, tablet 768 × 1024 and mobile 390 × 844 checks exercised the goal cards, filters, dialogs, contribution table, dashboard and notification dropdown. Assertions covered document and dialog width, keyboard opening, focus inside the dialog, Escape dismissal, labels and progress values. A screen-reader audit remains a manual check. Failure screenshots and traces are configured in ignored Playwright output. Treat traces as sensitive test artifacts.

Component checks covered server errors and retry, validation, preserving stale data with a warning, duplicate submit guards, key reuse, cancellation, late results, account changes, and combined bell filtering and counts. Mocked Web Audio covered activation failure, volume ramps, master and individual switches, critical preemption of celebrations, overlap prevention and disposal. Actual audible output was not tested.

## Findings and fixes

- The pending financial request reader trusted any JSON value. A partial stored object could crash the confirmation UI or select the wrong request path. Strict discriminated validation now checks the operation, UUIDs, amount, date and optional notes before offering a retry. A malformed record must be reconciled against the server ledger before manually resubmitting.
- The first frontend coverage run passed 96 of 97 tests. The new account-switch mock shared a single-use Response across refreshes. Updated it to issue a fresh response per fetch and verify the second account before releasing the delayed read. All 11 goal component tests passed in a focused rerun. The counts below exclude repeats.
- No changes to financial calculations, authentication, database schema or applied migrations. No production data was used. No commits or pushes.

## Commands and build checks

| Working directory | Command | Result |
|---|---|---|
| backend | `npm.cmd run test:coverage` | Vitest integration and Node test suites run with coverage |
| frontend | `npm.cmd run test:coverage -- --maxWorkers=1` | React and client tests with V8 coverage |
| frontend | `npm.cmd test -- tests/goals.test.tsx --maxWorkers=1` | 11 passed |
| frontend | `npm.cmd run test:e2e` | 16 Chromium tests passed |
| backend | `npm.cmd run db:validate` | Schema valid |
| backend | `node_modules\.bin\prisma.cmd migrate status` | All eight migrations current on local development PostgreSQL |
| backend | `node_modules\.bin\tsc.cmd --noEmit` | Passed |
| frontend | `node_modules\.bin\tsc.cmd -b` | Passed |
| frontend | `npm.cmd run lint` | Passed |
| backend | `..\frontend\node_modules\.bin\oxlint.cmd tests/contributions.test.ts src/services/goal.service.ts src/services/goal-notifications.ts src/services/goal-milestones.ts src/services/contribution.service.ts` | Passed, no backend lint script |
| repository root | `npm.cmd run build` | Prisma generation, backend TypeScript, frontend TypeScript and Vite passed |

Vite emitted a non-blocking size warning for the 533.54 kB main JavaScript chunk (165.44 kB gzip). TypeScript checks cover configured application projects. Test files run through their respective test runners.

## Final results

| Suite | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Backend Vitest and Supertest | 76 | 0 | 0 |
| Backend Node test runner | 47 | 0 | 0 |
| Frontend Vitest and React Testing Library | 97 | 0 | 0 |
| Playwright Chromium | 16 | 0 | 0 |
| **Total** | **236** | **0** | **0** |

| Coverage scope | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| Backend Vitest | 90.44% | 86.32% | 90.69% | 90.99% |
| Backend Node runner | Unreported | 91.41% | 79.44% | 78.64% |
| Frontend Vitest | 87.15% | 80.57% | 86.04% | 90.84% |

These are separate runner totals across their configured source sets. No merged backend or goal-only coverage percentage was calculated. End-to-end code coverage was not collected.

## Readiness

The automated checks passed for the tested Windows, Chromium and PostgreSQL environment. No unresolved blocking defects were observed. Before release, listen to milestone, completion, warning and critical tones on real hardware, including mute, volume and autoplay behaviour. Check assistive technology and any other supported browsers manually. Large-ledger latency and the Vite chunk warning remain follow-up items.
