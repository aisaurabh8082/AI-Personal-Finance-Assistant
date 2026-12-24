# Financial data model

The existing User fields, authentication constraints and registration flow are unchanged.
User.categories and User.transactions are Prisma relation lists. Each user can own zero
or more of either record. Category.transactions is the list of entries assigned to a category.
These lists add no columns to users.

## Shared fields

| Prisma field | Meaning in both tables |
| --- | --- |
| id | Prisma generates a UUID primary key for each row. |
| userId | Required UUID foreign key to users.id identifying the owner. |
| type | PostgreSQL TransactionType enum accepting only INCOME and EXPENSE. |
| createdAt | Timestamp defaulting to database insertion time. |
| updatedAt | Timestamp maintained by Prisma on writes. Raw SQL writers must maintain it themselves. |

## Category

| Field | Meaning |
| --- | --- |
| name | Required display label. Blank and whitespace-only values fail a CHECK. |
| icon | Optional text identifier for a UI icon. |
| color | Optional text for a display colour. |
| isArchived | Defaults to false. Archive by setting true to retain history. Future selection queries should exclude archived categories. |

The unique expression index compares names within each (user_id, type) pair.
PostgreSQL collapses whitespace runs to one space, trims outer spaces and applies
lower using the database locale. Thus “Home Office” and “ home  OFFICE ” conflict.
The original spelling is stored. Archived rows keep their names reserved.
Archiving does not block database writes to the category.

Call `initializeDefaultCategories(db, userId)` from a future workflow with a Prisma
client or transaction client. It inserts 12 expense and 6 income labels via one
createMany with skipDuplicates. PostgreSQL handles concurrent conflicts. Existing
labels, customisations and archive flags remain intact. Nothing runs automatically.

## Transaction

| Field | Meaning |
| --- | --- |
| categoryId | Required UUID identifying the assigned category. |
| amount | Positive Decimal(14,2) magnitude, up to 999999999999.99. Type determines the direction. |
| description | Required text describing the entry. |
| transactionDate | PostgreSQL DATE for the calendar day, independent of insertion time. Use UTC midnight for Prisma date inputs. |
| notes | Optional free-form details. |

Decimal stores base-ten values exactly at the declared scale. Binary Float can
approximate values such as 0.1, introducing errors in sums. Use decimal strings
or Prisma.Decimal for monetary operations. PostgreSQL rounds additional fractional
digits before checking positivity. The check also excludes numeric NaN.

## Migration and query paths

The create_financial_models migration wraps the new enum, tables, checks, indexes
and foreign keys in BEGIN and COMMIT. It has no data updates or seed statements.
The amount and name checks and normalized unique index are SQL additions to the
Prisma diff. Preserve them when reviewing future migrations.

The unique key on categories(id, user_id, type) provides the exact target for
the composite foreign key from transactions(category_id, user_id, type).
All three values must match one row. A valid category UUID alone cannot link a
different owner's category or an income category to an expense. RESTRICT prevents
deletion or key changes while dependent rows exist. Ordinary edits and archiving
remain possible. This protects references, not read access. Future queries must
still scope data to the authenticated owner.

| Transaction B-tree index | Dashboard use |
| --- | --- |
| user_id, transaction_date | Select a user's month using an inclusive start and exclusive next month, or scan backwards for recent transactions. |
| user_id, type, transaction_date | Match owner and direction before scanning a date range for income or expense totals. |
| category_id | Find entries for a category, join to labels for breakdowns and check for dependent entries during category edits. |

Run `npm test` in backend for the isolated PostgreSQL tests. The runner applies
both migrations to a temporary cluster and generates the client before testing.
Run `npm run db:validate` and `npm run build` for schema and TypeScript checks.
