# Financial function registry

Task 5 introduces a backend-owned registry for ten read-only financial operations. Each operation has a fixed name, version, description, strict Zod argument validation, a provider JSON schema and a bounded handler. The handler receives the authenticated user ID from the chat service. User IDs, SQL, credentials and unrestricted filters are never tool parameters.

The registry currently covers income, expenses, category spending, savings, budget status, current goal snapshots, period comparisons, recurring patterns, anomalies and hypothetical savings reductions. The scenario calculator does not mutate records and labels its output as hypothetical. Category labels are the privacy-safe context aliases such as `C1`.

`executeFinancialTool` rejects unknown names and malformed arguments, honors cancellation, validates results and uses a five-second timeout. Tool calls remain disabled until the Responses API orchestration layer is enabled. That layer must preserve `store:false`, validate every function call, cap calls and rounds, and settle each provider attempt through the existing usage tracker.

No provider request or database migration is performed by registry initialization. The registry is intentionally independent of Express and can be tested with synthetic contexts.
