# Authentication, dashboard and transaction verification

Run from the repository root. Use Node 24, npm, and a local PostgreSQL installation
that includes `initdb`, `pg_ctl` and `createdb`. Run as a regular user with permission
to start PostgreSQL. No running database or development server is required for tests.
On Windows the default binary directory is `C:\Program Files\PostgreSQL\19\bin`.
For other installations set `PG_BIN` to the absolute PostgreSQL bin directory.
On Unix the tools can also be on PATH.

## First run

```powershell
npm ci
npm ci --prefix backend
npm ci --prefix frontend
Set-Location frontend
npx playwright install chromium --only-shell
Set-Location ..
```

The browser suite binds 127.0.0.1 ports 15000 (Express) and 15173 (built React app).
Keep these ports free. A port conflict fails the suite. Existing servers are never reused.
Run the commands sequentially because the backend and browser suites generate Prisma Client.

| Root command | What it checks |
| --- | --- |
| `npm test` | Backend, React and Chromium suites in order |
| `npm run test:backend` | Vitest and Supertest for transaction and category checks, followed by Node tests for authentication, dashboard, database constraints and calculations |
| `npm run test:frontend` | Vitest, jsdom and React Testing Library using the application routes and simulated HTTP responses |
| `npm run test:e2e` | Playwright Chromium, the built app, local API and PostgreSQL |
| `npm run test:coverage` | Reruns backend and frontend suites with separate V8 reports |
| `npm run build` | Normal Prisma generation, backend TypeScript compilation, frontend type check and Vite build |
| `npm --prefix frontend run lint` | Frontend lint |

Normal builds use the usual project environment, including DATABASE_URL for Prisma
configuration. Test commands supply their own configuration. Backend Vitest coverage
includes src TypeScript excluding generated code and writes coverage/coverage-summary.json
under backend. Node coverage reports loaded src TypeScript separately. The suites
overlap and their percentages should not be averaged. Frontend coverage includes all
src TypeScript except declarations and writes HTML under frontend/coverage.
Browser tests are counted separately and do not contribute to these percentages.

The transaction suite traverses 127 tied records at sizes 10, 25 and 50 and
checks every ID against the expected order. The performance check counts SELECT
statements for two page sizes without printing SQL or parameter values. Elapsed
times are local observations, not latency guarantees. The separate February 2024
fixture checks ten entries totaling INR 145000.00 income and INR 32599.50 expenses.

## Isolation and security checks

Use the npm commands above. Running database tests directly bypasses provisioning
and is rejected by the test guard. No test credentials need to be saved in .env.

- backend/tests/run.mjs starts a new loopback-only PostgreSQL cluster under a unique
  backend/node_modules/auth-pg-* directory. It generates a password and signing key
  per run, overrides database and JWT settings and creates ai_finance_assistant_test.
  Before migrating, tests/verify-database.cjs checks the URL guard, connected database,
  role, loopback address and exact cluster data directory. A mismatch aborts the run.
  Playwright starts Express with that same verified environment.
- The runner stops that cluster and removes only its own temporary directory on normal
  completion or test failure. A forced process kill can interrupt cleanup. Identify
  the specific test data directory before stopping an orphaned cluster. Never reset
  an application database to clean up tests.
- Backend tests exercise production Secure cookie attributes, required claims, invalid
  tokens, request origins, limits, redacted errors and cookie clearing. The browser
  uses local HTTP with the standard nonproduction cookie settings. Accounts use random
  email addresses. Playwright traces, screenshots and video are disabled.
- The expiration fixture issues an already expired JWT with the temporary key and
  correct user, issuer and audience. Focus triggers an actual /me request and a 401.
  The application token lifetime stays unchanged. Logout removes the browser cookie.
  A retained copy of a stateless token remains valid until expiry.

## Financial reference scenario

The API and Playwright suites share backend/tests/dashboard-fixture.ts. Every
invocation owns a fresh pair of users with random IDs. The second user's
999999999999.99 income must never appear in the primary account. The primary
account's lifetime balance stays at 170000.00 when switching months.

| Selected month | Income | Expenses | Net savings | Savings rate |
| --- | ---: | ---: | ---: | ---: |
| November 2026 | 110000.00 | 25000.00 | 85000.00 | 77.27% |
| December 2026 | 120000.00 | 35000.00 | 85000.00 | 70.83% |

The December transport category is archived. Four expenses share the same
transaction date and creation time, so descending UUID order breaks ties.
The browser uses America/Los_Angeles for this scenario to catch UTC dates
displayed as the preceding day. The backend's calendar remains Asia/Kolkata.
Unit tests inject a fixed validation month to check the next-month cutoff.

## Manual browser check

With the normal local app running, open /dashboard in a fresh browser profile.
Confirm redirection to /login. Create a unique dummy account, check the success
notice, try a wrong password, then sign in correctly. Verify the displayed identity,
reload, and visit /login to check the authenticated redirect. Log out, refresh
/dashboard and confirm that sign-in is required. Avoid copying cookies or logging
passwords. Use the automated browser suite for a disposable account and database.
