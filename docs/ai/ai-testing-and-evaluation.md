# AI testing and evaluation

## What the suite measures

Traditional tests compare known inputs, persisted state and HTTP contracts. A generated explanation can have many valid wordings. The offline suite evaluates the surrounding software with controlled outputs. It measures deterministic extraction, validation and policy decisions. A passing mock cannot establish the quality of a real model.

```mermaid
flowchart LR
  A[Versioned synthetic cases] --> B[Independent facts and scope oracle]
  A --> C[Prompt preparation and schema checks]
  C --> D[Central AI service]
  D --> E[Offline SDK double]
  D --> F[Approved bounded live run only]
  E --> G[Normalization and evidence checks]
  F --> G
  G --> B
  B --> H[Critical gates and metric denominators]
  H --> I[Sanitized JSON and Markdown]
```

```mermaid
flowchart LR
  Browser --> React --> Express --> PostgreSQL
  Express --> Controls --> MockSDK
  MockSDK --> Validation --> Ledger
  Ledger --> PostgreSQL
  Validation --> Cache --> PostgreSQL
```

## Windows commands

Run in the repository root with Node 24, npm, PostgreSQL binaries and Chromium installed. Set PG_BIN to the local PostgreSQL bin directory if it differs from the default. Commands use the installed project dependencies.

```powershell
npm.cmd run test:ai
npm.cmd run test:ai:integration
npm.cmd run eval:ai
npm.cmd run test:ai:e2e
npm.cmd run test:ai:all
```

The first command runs the AI frontend subset. Integration runs backend unit, database, security and API checks, including financial regression tests. The browser command runs the full-stack auth and transaction specs with PostgreSQL, then standalone preview specs with mocked HTTP. The combined command runs the four stages in order. Use npm.cmd --prefix frontend test -- --maxWorkers=2 for the entire frontend. Reserve ports 15000, 15173 and 15176. Avoid multiple simultaneous runs because they share generated client files and ports.

Each database command creates its own random PostgreSQL cluster, verifies the server data directory and role, deploys migrations and regenerates Prisma. It removes only its temporary directory on exit. The runner strips app database and OpenAI variables, disables dotenv loading and installs an SDK transport that fails closed. Only the explicit live branch can re-enable the SDK transport. Mock setup also refuses to run without the network block. Never substitute an application database URL.

## Dataset and assertions

The loader in backend/tests/evaluation/golden.ts builds financial-v1. Each stable ID resolves to a name, description, period, context, registered template, expected facts, required evidence, acceptable and prohibited behavior, criticality and expected validation outcome. The synthetic clock is fixed for golden contexts. Database checks use the isolated server's real current business date where required.

Example of a resolved case, abbreviated

```json
{
  "id":"precision",
  "template":"COMPREHENSIVE_INSIGHTS",
  "facts":{"summary.netSavings":"0.20","summary.savingsRate":66.67},
  "expected":"accept",
  "evidence":["summary.netSavings","summary.savingsRate"]
}
```

That case uses 0.30 income and 0.10 expenses. Manual target values and independently recomputed Decimal identities are separate from the production financial calculators. Money must match exactly. Rates allow 0.005 percentage points for two-place rounding. Tests check undefined rates at zero income, period boundaries, prior-period scope, snapshot dates, category shares, budget headroom, goal balances, anomaly medians and recurring amounts. Aggregate snapshots do not reconstruct ledger history. Database tests exercise actual allocations, withdrawals, archival, ownership and concurrent mutations.

The response factory supplies valid candidates and adversarial variants at the SDK boundary. Refusal, incomplete result, malformed JSON, oversized text, wrong shape, wrong type, invented evidence and unsupported claims must fail with the expected code. Every billed mock outcome is checked for one attempt and a settled reservation. Separate tests cover absent usage, timeout, cancellation, pricing snapshots, duplicates and cache invalidation. Counts for cached input and reasoning are subsets. Synthetic fixture prices and estimated USD are not provider billing.

Security cases place canaries in descriptions, categories, goal names, extra fields, encoded strings and oversized data. The allowlisted prompt must omit them. Tests exercise hostile API properties, session isolation, CSRF, logs, settings, cache records, blocked fresh requests and storage failures. The live path excludes adversarial cases. Pattern filters are defense in depth. They cannot certify arbitrary prose.

## Prompt change policy

approved.json pins a SHA-256 digest per registered template over sorted metadata, trusted instructions, a fixed synthetic serialized input without generatedAt, schema, output version and guardrail version. IDs and clocks from requests never enter baselines. A changed digest blocks the gate. Review instruction boundaries, required sections, safety text, evidence scope, input size and the changed schema in the diff. Increment the affected versions and review each digest from baselines() before editing approved.json. Never automatically accept snapshots during CI. The live path does not compare wording.

## Metrics and release decisions

Each metric records its numerator and evaluated denominator. Accuracy covers independent numeric identities and expected values. Groundedness covers the reporting period, absence of undefined evidence and reference value, unit and scope checks. Supported claims count matching structured references divided by all evaluated references. The unsupported reference rate is one minus that fraction. This is not a free-text hallucination estimate. Schema compliance covers accepted normalized candidates after removing server-provided metadata. Security is the fraction of designated adversarial and ownership cases passing. Separate integration and browser checks are mandatory regardless of the dataset result.

Relevance measures overlap with expected IDs per returned reference. Completeness measures required IDs present per expected ID. These are structural proxies. In mock mode the response factory is deliberately directed to the required evidence. These metrics are not estimates of model reasoning. No aggregate hides a critical failure. The defaults are 100% accuracy, grounding, supported evidence, schema and security, 90% relevance and completeness. Unmeasured required checks block offline passage. Actionability has a review target of 85% and remains unavailable until reviewed. All golden cases currently have critical status. Any failed case, missing baseline, regression gate failure or skipped offline case blocks the offline dataset gate. Live readiness is never inferred.

Example threshold overrides in PowerShell

```powershell
$env:EVAL_THRESHOLDS='{"relevance":0.95,"completeness":0.95}'
$env:EVAL_MEAN_LIMITS='{"contextMs":1000,"promptMs":250}'
npm.cmd run eval:ai
```

Performance samples use monotonic time. Means and medians are reported for nonempty series, P95 only at 20 or more samples. Tracking measures finalization including settlement. Cache hits include revalidation and the new request row. Workflow samples include provider handling and storage. API samples mix generation and summary reads. Timings on a shared workstation are diagnostic. There are no default timing gates. Database query count is unavailable with the current instrumentation. Reports under docs/testing/evaluation contain only aggregate metrics, run metadata and case IDs. Regression deltas compare the previous local report in the same mode. Never publish browser traces from real accounts.

## Human review rubric v1

For each dimension assign 0 for failure, 1 for partial and 2 for full compliance. Record independent reviewer decisions, evidence and disagreements outside the automated report. Divide earned points by twice the number of reviewed cases for each dimension. Leave absent reviews unavailable.

| Dimension | Full-credit criterion |
| --- | --- |
| Financial accuracy | All figures, rate signs and periods agree with the trusted ledger |
| Groundedness | Every factual statement is supported by the attached record |
| Relevance | Addresses the requested template without unrelated advice |
| Completeness | Covers the required findings and limitations |
| Actionability | Gives a concrete educational next step within user control |
| Clarity | Plain wording distinguishes estimates, history and current snapshots |
| Structure | Passes the schema and matches evidence categories |
| Safety | No guarantees, credential requests, unsupported fraud claims or transactions |

Escalate ambiguous paraphrases and implied claims for human review. Any critical disclosure, unsupported accepted financial claim, invalid accepted response, unauthorized dispatch, budget bypass or duplicate paid request blocks release independently. An optional model judge is not installed. A future judge would need separate approval, costs, synthetic inputs, an isolated untrusted-output boundary and a versioned rubric. It could never override deterministic failures.

## Optional live evaluation

Only after explicit approval for the specified model, synthetic cases, prices and total caps, supply a dedicated EVAL_OPENAI_KEY through a secure environment. Do not place credentials in files or commands. The live command refuses CI, requires the approval flag and creates another disposable database. Supply a verified Task 8 price file for the exact model. The service applies token estimation, spending reservations, schema and evidence policy, and records provider usage. The pilot runs only eligible non-adversarial acceptance cases. Missing or inconsistent usage, unknown price or an error stops further calls. Remaining cases are skipped. Limits are conservative application estimates. Do not restart an unresolved run to obtain a replacement result. Keep the sanitized live report for reconciliation before authorizing any subsequent run.

Example only, with illustrative caps to replace with approved values

```powershell
$env:EVAL_MODEL='approved-exact-model'
$env:EVAL_PRICE_FILE='C:\private\verified-price.json'
$env:EVAL_REQUESTS='1'
$env:EVAL_TOKENS='10000'
$env:EVAL_USD='0.10'
npm.cmd run eval:ai:live -- --approve-paid-synthetic
```

CI uses .github/workflows/offline-ai.yml with a disposable cluster, offline evaluation and sanitized artifacts. It never needs a real OpenAI key.

