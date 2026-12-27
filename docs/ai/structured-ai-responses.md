# Structured financial responses

Structured Outputs constrains a completed model response to a JSON Schema. JSON mode only asks for valid JSON. Neither establishes that a financial claim is true. The backend checks the response again, resolves evidence and supplies trusted metadata. This task provides an internal generation method and offline development validation only.

## Architecture

```mermaid
flowchart TD
  A[Authenticated user and analytics period] --> C[Task 3 financial context]
  C --> P[Task 4 template and optimization]
  P --> E[Request-local evidence map]
  P --> I[Instructions plus JSON with approved IDs]
  S[Registered Zod schema] --> F[Strict text.format]
  I --> G[Internal generateStructured]
  F --> G
  G --> O[Shared Responses client]
  O --> R[Status, refusal and completion checks]
  R --> J[Parse JSON]
  J --> V[Zod validation]
  D[Offline candidate] --> V
  S --> V
  E --> B[Financial rules]
  V --> B
  B --> N[Normalized insights and resolved evidence]
```

## Internal generation flow

```mermaid
sequenceDiagram
  participant A as Backend feature
  participant S as AI service
  participant P as OpenAI provider
  participant V as Domain validator
  A->>S: Context, template and registered schema reference
  S->>S: Prepare prompt, bind evidence and check budget
  S->>P: Configured model, strict schema, store false
  P->>P: Inspect status, errors, usage and refusal
  alt Completed text
    P-->>S: JSON text and available usage
    S->>V: Parse, validate, resolve and normalize
    V-->>S: Validated result or sanitized error
  else Refused or incomplete
    P-->>S: Typed error with available usage
  end
  S-->>A: Result or typed failure
```

[Registry](../../backend/src/services/ai/structured/registry.ts) defines FINANCIAL_INSIGHTS version 1.0.0. All seven financial templates use version 1.1.0 with uppercase categories and severities. Keep schema and prompt versions independent. Reject unknown references and version mismatches. Register incompatible changes under a new schema version and retest every supported template.

Zod is the source for the provider schema, runtime validation and TypeScript Candidate via z.infer. Strict objects require all fields and reject unknown properties. The SDK helper zodTextFormat generates JSON Schema with strict enabled. The provider uses responses.create so refusal, incomplete output and token usage can be handled before explicit parsing, including when a token limit cuts JSON in half. See the [Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs/) and [configured model capabilities](https://developers.openai.com/api/docs/models/gpt-6-luna/).

Example internal invocation for a future authorized backend feature. This can spend credits and is never called by the development endpoints.

```ts
const result = await generateStructured(
  { templateId: 'SAVINGS_ANALYSIS', context, requestId },
  { id: 'FINANCIAL_INSIGHTS', version: '1.0.0' },
  signal,
);
```

The provider receives the configured model, instructions, JSON input, max_output_tokens, store set to false and text.format with type json_schema, name FINANCIAL_INSIGHTS, strict true and the generated schema. There is no alternative-model or JSON-mode fallback. Supported model aliases are explicitly listed in the adapter. An unlisted model fails locally even if the provider later adds support. Project access and live compatibility require separate verification.

## Evidence and normalization

The prompt includes approvedEvidenceIds computed from selected and optimized sections. The server retains a local map for this invocation. Its entries carry a label, metric, value, unit, compatible categories and date scope. INR uses Decimal strings. Missing rates and unavailable metrics do not become zero. Comparison evidence includes both periods. Goal evidence uses the snapshot date and recurring estimates use the last payment date.

IDs are reusable names within a context. They do not confer access to records. A candidate containing summary.netSavings always resolves against the current authenticated account and period. No client value, owner, date, schema or evidence map is accepted. An ID absent from this scope fails. A copied ID common to two users cannot identify its original author. No financial context is cached.

The response contains a summary of at most 240 characters, up to three insights and up to four model limitations. Insight titles, descriptions and recommendations are limited to 72, 200 and 160 characters. Each insight requires one to four distinct evidence IDs. Priorities range from 1 (highest) to 5. Ties use stable backend-generated IDs. Duplicate normalized category/title pairs are rejected. The backend adds actual evidence, context limitations, schema and prompt versions, reporting period, generation time, provider metadata and disclaimer. Offline validation has a new request ID, null provider, model and duration, and no usage.

Rules check category relevance, negative savings, zero-income ratios, exact remaining budget, goal snapshot, historical coverage and significant risk support for CRITICAL. Prose with numerical claims is rejected. Display authoritative values using evidence labels, units and scopes. Never treat remaining budget as cash or allocated savings as an expense. Empty insights are allowed when evidence is insufficient.

A valid reference does not prove that prose accurately interprets it. English phrase checks are conservative and can miss paraphrases or reject benign wording. They cannot prove factual correctness, detect every sensitive string or prevent all injection. Treat generated text as untrusted plain text. Never supply credentials or personal data in test candidates.

## Budgets and failures

OPENAI_MAX_OUTPUT_TOKENS continues to limit text. The connection check is additionally capped at 100. Set OPENAI_STRUCTURED_MAX_OUTPUT_TOKENS explicitly to an integer from 1600 to 4096 for future generation. Blank, missing or invalid settings disable structured dispatch. A request can lower the configured cap within that range. The separate minimum allows room for three concise insights but cannot guarantee completion across tokenizers or reasoning models. Task 4 preview recommendations remain subject to the original text cap.

The AI service keeps existing timeouts, cancellation and bounded retries for temporary failures. Refusals, incomplete responses, invalid JSON, invalid fields, unsupported references and failed business checks return typed errors without repairs or partial insights. Actual usage is retained when supplied, including failed validation. Logs contain request metadata and sanitized codes only.

## Offline verification in PowerShell

Use the [development login instructions](openai-setup.md#start-and-authenticate) to set $base, $headers and $session. No OpenAI key or structured budget is needed. Use a synthetic account with expenses greater than income for the example.

```powershell
(Invoke-RestMethod "$base/ai/schemas" -WebSession $session).data.schemas
$body = @{
  template = 'SAVINGS_ANALYSIS'
  analytics = @{ period = 'this_month' }
  candidate = @{
    summary = 'Savings are negative.'
    insights = @(@{
      category = 'SAVINGS'
      severity = 'WARNING'
      title = 'Savings deficit'
      description = 'Expenses exceed income.'
      recommendation = 'Review flexible costs.'
      priority = 2
      evidenceIds = @('summary.netSavings')
    })
    dataLimitations = @()
  }
}
$uri = "$base/ai/structured/validate"
$result = Invoke-RestMethod $uri -Method Post -WebSession $session -Headers $headers -ContentType 'application/json' -Body ($body | ConvertTo-Json -Depth 8)
$result.data.insights[0].evidence
```

Example resolved evidence excerpt for a synthetic deficit

```json
{"id":"summary.netSavings","metric":"netSavings","label":"Net savings","value":"-350.00","unit":"INR","scope":{"reportingPeriod":{"startInclusive":"2024-01-01","endExclusive":"2024-02-01"}}}
```

Changing evidenceIds to ["summary.invented"] produces HTTP 422 with AI_UNKNOWN_EVIDENCE. Adding an amount property to an insight produces AI_SCHEMA_INVALID. Invalid envelopes or dates return 400, oversized JSON returns 413 and unauthenticated or nondevelopment access returns 401 or 403. Both routes use no-store and share a per-process ten-request per minute limit per account. POST requires trusted Origin and application/json. Run npm.cmd test in backend for mocked SDK and isolated database checks.
