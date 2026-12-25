# Financial goals storage contract

A goal belongs to one user. Its ledger uses positive magnitudes. Allocated savings equal total CONTRIBUTION amounts minus total WITHDRAWAL amounts. These entries reserve or release existing savings and never generate expenses or income. Keep transactions and budgets independent.

## Service responsibilities

- Serialize allocation mutations for each user across all goals. In one database transaction, lock the user row before reading savings and ledger totals, validate the request and append the entry. Coordinate transaction mutations using the same lock order.
- A contribution must fit both available unallocated savings and the remaining target. A withdrawal must fit the existing allocation. For backdated entries, check the resulting historical balances through the present in deterministic ledger order. Reject withdrawals that make any balance negative. The database checks individual rows only.
- If a transaction edit or deletion creates an allocation shortfall, surface the deficit and preserve the ledger. Never silently rebalance goals.
- Archive under the same lock and transaction. Append a withdrawal for any positive outstanding allocation before setting ARCHIVED and archived_at together. Preserve the entire history.
- Validate real calendar dates as YYYY-MM-DD against today in Asia/Kolkata. Keep DATE values independent of timestamp conversion. Reject new deadlines in the past and future ledger dates. Existing overdue goals remain readable.
- Derive effective status in order. ARCHIVED takes precedence, then COMPLETED when allocation reaches the target, then PAUSED, then OVERDUE after the deadline, otherwise ACTIVE. Derive balances, remaining targets, percentages, monthly requirements and completion projections when reading.
- Map uppercase database enums to frontend labels at the API boundary, including EMERGENCY_FUND to Emergency Fund.

