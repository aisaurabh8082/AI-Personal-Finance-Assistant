# Category management

Deploy the pending nullable users.categories_initialized_at migration with the normal Prisma migration process before starting this release. It changes no category or financial rows. The existing unique index on owner, type and normalized name remains in force. The application collapses whitespace and the PostgreSQL index folds case, including for archived names.

## API

Use the existing session cookie. Writes require the configured frontend Origin and application/json. Send an empty JSON object for archive and restore. The server derives ownership from the verified cookie.

| Method | URL | Input and result |
| --- | --- | --- |
| GET | /api/categories | Optional type=INCOME or EXPENSE and includeArchived=true or false. Returns data.categories alphabetically, active only by default. |
| POST | /api/categories | Required name and type, optional icon and color. Returns 201 and data.category. |
| PATCH | /api/categories/:id | Supply one or more of name, icon and color. Returns data.category. |
| PATCH | /api/categories/:id/archive | Idempotently hide from new transactions. Returns data.category. |
| PATCH | /api/categories/:id/restore | Idempotently reactivate. Returns data.category. |

Category fields are id, name, type, icon, color and isArchived. Use a UUID for id. Names must contain 2–50 characters after normalization. Icons are tag, home, shopping-cart, car or wallet. Colors accept #RGB or #RRGGBB. Success responses include status "success". Errors use status "error" and message. Expect 400 for invalid input, 401 for missing authentication, 403 for an untrusted origin, 415 for unsupported content, 404 for missing or foreign records and 409 for duplicate names.

## Existing accounts

After migration, successful login initializes defaults once for accounts with a null completion timestamp, before issuing the session cookie. Registration still initializes defaults atomically. Category reads remain read-only. Existing sessions can sign in again or use the optional administrative backfill below. Check the configured target before running commands from backend.

```sh
npm run categories:backfill -- --dry-run
npm run categories:backfill -- --apply
```

Dry run is the default. It reports eligible and reviewRequired account counts without writing. Apply processes users in batches of 100 with a separate atomic claim and insert per account. created counts inserted categories. Rerun after interruption to finish. Completed users are skipped even after renaming or archiving defaults.

Bulk mode skips unmarked accounts with existing categories because legacy rows have no origin metadata. The login upgrade fills missing canonical names on these accounts without updating any existing row. If an installation previously seeded defaults outside the tracked initializer, review unmarked accounts before deploying to avoid reintroducing old names after a rename. Compare the following read-only results with src/services/default-categories.ts.

```sql
SELECT u.id, c.type, c.name, c.is_archived
FROM users u JOIN categories c ON c.user_id = u.id
WHERE u.categories_initialized_at IS NULL
ORDER BY u.id, c.type, c.name;
```

For a reviewed account that needs all missing canonical names, replace USER_UUID below with its UUID. Existing equivalents, including archived rows, are retained. Do not use --reviewed for an account with renamed defaults that should stay renamed. Leave it excluded from bulk runs.

```sh
npm run categories:backfill -- --dry-run USER_UUID --reviewed
npm run categories:backfill -- --apply USER_UUID --reviewed
```

Registration creates all 18 defaults and the marker within the user transaction. Failures roll back the account. Category changes preserve transaction foreign keys and take effect on the next dashboard fetch.

## Implementation map

| Backend files | Responsibility |
| --- | --- |
| prisma/schema.prisma, prisma/migrations/20261224210000_category_initialization/migration.sql | Nullable completion timestamp on users |
| src/generated/prisma/commonInputTypes.ts, internal/class.ts and internal/prismaNamespace*.ts | Generated client metadata and types for the timestamp. Regenerate with npm run db:generate. |
| src/services/auth.service.ts, default-categories.ts | Register atomically and claim initialization once |
| src/services/backfill.ts, src/scripts/backfill.ts | Batch selection, review exclusions and CLI arguments |
| src/app.ts, src/routes/category.routes.ts | Mount the endpoints and check the authenticated account |
| src/controllers/category.controller.ts, src/validations/category.validation.ts | Strict request validation and response envelopes |
| src/services/category.service.ts | Owner-scoped Prisma queries, public response fields and conflict handling |
| package.json, package-lock.json, tests/run.mjs | Backfill command, test dependencies and isolated Vitest execution |
| tests/categories.test.ts, tests/auth.test.ts, tests/dashboard-fixture.ts | API and initializer tests, disposable account cleanup and reuse of registered defaults |

| Frontend files | Responsibility |
| --- | --- |
| src/components/AuthRoutes.tsx | Remount protected content on account changes to discard previous data |
| src/hooks/useCategories.ts | Credentialed requests, response validation, cancellation, retry and list refresh |
| src/components/CategoryManager.tsx | Category list, form, preview, confirmations and dashboard entry point |
| src/pages/Transactions.tsx, src/pages/Dashboard.tsx | Connect page controls and the shared transaction dialog |
| src/components/TransactionDialogs.tsx, src/validations/transaction.ts | Category choices by type and the historical assignment exception |
| src/styles/transactions.css | Responsive dialog, preview, list and action styling |
| tests/categories.test.tsx, e2e/auth.spec.ts, e2e/transactions.spec.ts | Account isolation, loading and retry, live category lifecycle and transaction navigation with a local preview server |
