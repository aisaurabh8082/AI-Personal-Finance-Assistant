# Financial prompt engineering

Context engineering selects and normalizes the financial facts. Prompt engineering gives a model a task, defines what counts as evidence and specifies how to communicate limitations. This module prepares instructions and data for offline inspection. Neither route calls a model.

## Architecture

```mermaid
flowchart LR
  R[Versioned registry] --> B[Financial prompt builder]
  I[Shared instructions] --> B
  C[Task 3 financial context] --> V[Zod allowlist]
  V --> B
  B --> P[Select relevant sections]
  P --> O[Task 3 optimizer]
  O --> D[Instructions, input JSON and size metadata]
  L[Task 2 limits and backend output cap] --> B
```

## Request flow

```mermaid
sequenceDiagram
  participant D as Developer
  participant R as Express
  participant C as Context builder
  participant P as Prompt builder
  D->>R: GET /api/ai/prompts/preview
  R->>R: Authenticate, require development, rate limit, validate query
  R->>C: Trusted user ID and reporting period
  C-->>R: Sanitized financial context
  R->>P: Registry ID and validated context
  P->>P: Validate, select, measure and reduce if needed
  P-->>R: Prompt preview or typed error
  R-->>D: No-store JSON
```

GET /api/ai/prompts returns catalog metadata under data.templates without reading financial records. Both routes share a ten-request per account per minute limit within each process. The preview accepts the template ID and existing analytics parameters. No client options can change instructions, examples, models or budgets.

## Templates and versions

[Registry](../../backend/src/services/ai/prompts/registry.ts) entries start at 1.0.0 and accept context schema 1.0. Each requires reportingPeriod, dataQuality and financialSummary. The builder also keeps currency, timezone, generation time and schema version. The catalog exposes the raw output recommendation. The built prompt caps it at the server setting.

| ID | Additional required section | Optional evidence | Recommended tokens |
| --- | --- | --- | ---: |
| FINANCIAL_OVERVIEW | None | Comparison | 450 |
| SPENDING_ANALYSIS | Spending | Health and rule insights | 550 |
| BUDGET_ANALYSIS | Budget | Spending | 550 |
| SAVINGS_ANALYSIS | None | Health and comparison | 500 |
| FINANCIAL_GOALS | Current goals | Health | 600 |
| SPENDING_ANOMALIES | None | Anomalies and recurring patterns | 550 |
| COMPREHENSIVE_INSIGHTS | None | All remaining evidence | 900 |

A missing required section raises AI_MISSING_CONTEXT. Optional gaps remain visible through nulls and quality flags. Invalid data and incompatible versions fail validation. Keep IDs stable. Bump the patch version for wording refinements, minor for compatible changes in evidence or scope and major for incompatible behavior. Changes to shared instructions require reviewing every affected version. Only the current version is selectable. Identical context, backend settings, versions and options give identical prompts.

## Instructions and input

Role prompting establishes a personal finance educational assistant. Context-grounded prompting requires evidence from the supplied INR figures, distinguishes historical periods from current goal snapshots and defers all financial calculations to backend analytics. The shared instructions require calm, actionable observations with evidence, severity, limitations and an educational disclaimer. They prohibit invented figures, unsupported fraud allegations, guaranteed results, credential collection and financial actions.

Zero-shot prompts use the task and constraints without examples. Budget and savings templates also support few-shot prompting through a backend-only option. Their short synthetic examples are trusted constants labeled separately from actual input. The model is instructed never to copy example figures.

```ts
import { buildFinancialPrompt } from './ai/prompts/financial-prompt';

const overview = buildFinancialPrompt('FINANCIAL_OVERVIEW', context);
const savings = buildFinancialPrompt('SAVINGS_ANALYSIS', context, { fewShot: true });
```

Generated overview instruction excerpt

> Summarize income, expenses, net savings and savings rate. Compare with the previous period only when hasComparisonHistory is true.

Synthetic input excerpt, serialized separately in the input field

```json
{
  "currency": "INR",
  "financialSummary": {
    "totalIncome": "0.00",
    "totalExpenses": "350.00",
    "netSavings": "-350.00",
    "savingsRate": null
  },
  "financialComparison": null
}
```

The savings few-shot prompt additionally contains the instruction “Synthetic examples only. Never copy example amounts or facts into actual insights.” The financial JSON is identical in both savings modes.

## Privacy and injection risk

Only backend constants enter instructions. The builder revalidates the Task 3 allowlist, strips unknown fields, selects relevant sections and serializes JSON. Category aliases cannot carry arbitrary names. Commands in the data must be ignored. No tools or account mutations are exposed. Prompt design cannot eliminate injection or hallucination. Keep previews private, avoid logging either field and maintain authentication and isolation at the application layer. A sanitized preview still contains sensitive financial amounts.

## Size management

The options schema accepts fewShot and maxPromptBytes. The latter can lower the default 32,000-byte combined ceiling. Shared service limits remain 8,000 instruction and 32,000 input UTF-16 code units. Instruction and input sizes measure UTF-8 bytes of the two strings excluding transport framing. estimatedInputTokens rounds combined bytes divided by four upward. This is a planning heuristic, unrelated to measured provider usage.

The builder filters before measuring. When necessary it passes a copy to the context optimizer with a measurement function for the selected input. It retains the summary and safety instructions, shortens optional lists and reports omitted counts and contextReduced. Routine section selection alone does not count as reduction. AI_PROMPT_TOO_LARGE means the remaining prompt cannot fit. JSON is never sliced.

Task 1 defaults OPENAI_MAX_OUTPUT_TOKENS to 100. Full insight generation may require an explicit configuration change later. This implementation never raises that setting. Previews work without a key or enabled provider.

## Evaluation and manual checks

Run npm.cmd test in backend for the isolated synthetic suite. The [offline rubric](../../backend/tests/prompt-evaluation.ts) records expected behavior and prohibited claims for zero income, insufficient history, historical reports and absent budgets. Tests check prompt construction, wording, privacy and routing. They cannot measure actual model quality, factuality or complete injection resistance. Live evaluation requires separate approval.

Follow the [PowerShell startup and authentication steps](openai-setup.md#start-and-authenticate) with a local test account and NODE_ENV set to development. Skip the paid connection test.

```powershell
$prompts = "$base/ai/prompts"
(Invoke-RestMethod $prompts -WebSession $session).data.templates
$url = "$prompts/preview?template=COMPREHENSIVE_INSIGHTS&period=this_month"
$p = (Invoke-RestMethod $url -WebSession $session).data
$p | Select-Object templateId,templateVersion,contextSchemaVersion,combinedPromptSizeBytes,estimatedInputTokens,recommendedMaxOutputTokens,contextReduced
($p.input | ConvertFrom-Json).reportingPeriod
```

Verify 401 without login, 403 outside development and 400 for an unsupported template or an extra model parameter. Task 5 will define the response JSON schema, provider-enforced structured outputs and runtime response validation. The current output guidance is prose only.
