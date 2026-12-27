# Centralized AI service

Backend features call [generateText](../../backend/src/services/ai/ai.service.ts). The only HTTP consumer is the authenticated development connection check. It owns the fixed prompt and checks for the exact word CONNECTED. GET /api/ai/status reads local configuration only. See [setup and PowerShell checks](openai-setup.md).

```mermaid
flowchart TD
  F[Backend feature] --> S[generateText]
  S --> V{Enabled, configured and valid?}
  V -->|No| E[Typed AIError]
  V -->|Yes| P[OpenAIProvider]
  P --> C[Shared SDK client]
  C --> R[Responses API with store false]
  R --> N[Normalize output and usage]
  N -->|Completed text| T[AIResponse]
  N -->|Failure| B{Temporary and retries left?}
  B -->|Yes| D[Cancellable backoff]
  D --> P
  B -->|No| E
  E --> L[One structured log per logical request]
  T --> L
  E --> H[Connection adapter and global Express handler]
```

## Calling from a backend feature

Example from a module in src/services. Running this example with enabled credentials can incur API charges.

```ts
import { generateText } from './ai/ai.service';
import { AIError } from './ai/errors';
import type { AIRequest } from './ai/types';

async function checkGreeting(signal?: AbortSignal) {
  const request: AIRequest = {
    feature: 'greeting-check',
    instructions: 'Use one word.',
    input: 'Say hello.',
    maxOutputTokens: 32,
  };
  try {
    return await generateText(request, signal);
  } catch (error) {
    if (error instanceof AIError && error.code === 'AI_DISABLED') return undefined;
    throw error;
  }
}
```

Illustrative AIResponse with usage omitted because the provider supplied none

```json
{
  "requestId": "f397a8d6-5232-46a4-ab3e-1f5e87293891",
  "provider": "openai",
  "model": "example-model",
  "text": "Hello",
  "status": "completed",
  "durationMs": 410
}
```

## Contracts and lifecycle

[Types](../../backend/src/services/ai/types.ts) define the following request fields. Unknown fields, including model overrides, fail validation.

| Field | Rule |
| --- | --- |
| feature | Required static backend identifier, 1–64 characters, starts with a lowercase letter, then lowercase letters, digits, dots, underscores or hyphens |
| input | Required nonblank string up to 32,000 UTF-16 code units |
| instructions | Optional nonblank string up to 8,000 UTF-16 code units |
| maxOutputTokens | Optional positive integer at most OPENAI_MAX_OUTPUT_TOKENS. Defaults to the configured cap |
| requestId | Optional UUID supplied by trusted backend code. Otherwise generated once per call |

Keep feature names and IDs independent of user content. Request IDs stay stable across retries. The provider receives only the configured model, input, optional instructions, output limit and optional AbortSignal. The SDK client is initialized lazily and reused. No provider request runs at startup.

Successful calls return trimmed text and status completed. Optional usage contains inputTokens, outputTokens and totalTokens as reported. No counts are estimated. The connection endpoint retains flat counters with null for missing values. Wall-clock start time and monotonic elapsed milliseconds cover validation, attempts and backoff. A single JSON log includes request ID, feature, provider, available model, startedAt, attempts, durationMs, status, available usage and failure code. Usage describes the final response when available. Logs omit prompts, output, credentials, provider messages and stack traces. There is no usage database or cost calculation.

## Errors, timeouts and retries

[AIError](../../backend/src/services/ai/errors.ts) carries a stable code, a safe message, optional usage and a temporary flag. Only completed nonblank text is returned. Refusals, partial output and failed responses throw typed errors. The connection service translates internal codes to the Task 1 HTTP contract. The global handler sends explicitly mapped public errors and masks unexpected server failures.

| Condition | Internal codes |
| --- | --- |
| Configuration and validation | AI_DISABLED, AI_NOT_CONFIGURED, AI_INVALID_REQUEST |
| Credentials, quota and model access | AI_INVALID_API_KEY, AI_INSUFFICIENT_QUOTA, AI_MODEL_UNAVAILABLE |
| Transport and throttling | AI_TIMEOUT, AI_NETWORK_ERROR, AI_RATE_LIMITED |
| Output and cancellation | AI_EMPTY_RESPONSE, AI_INCOMPLETE_RESPONSE, AI_REFUSAL, AI_CANCELLED |
| Other failures | AI_PROVIDER_ERROR |

OPENAI_TIMEOUT_MS applies per SDK attempt (default 30,000 ms). SDK retries are disabled. OPENAI_MAX_RETRIES defaults to zero and allows up to five additional attempts. The service waits 500 ms before the first retry and doubles the delay each time. Only transient network failures, timeouts, temporary throttling and selected server errors (500, 502, 503, 504) qualify. Credentials, quota, unsupported models, invalid requests, refusals and incomplete output do not qualify. Pass an AbortSignal to cancel before dispatch, during backoff or in flight. Cancellation cannot guarantee that a dispatched request incurred no usage.

## Adding a provider

1. Implement AIProvider with a stable name and a generate method accepting ProviderRequest and an optional AbortSignal.
2. Keep authentication, SDK setup, text extraction, refusal detection, usage normalization and temporary failure classification inside the adapter. Disable any built-in retry loop.
3. Extend backend configuration and select the adapter and model in the service. Today only the OpenAI configuration exists. Keep provider selection out of HTTP payloads.
4. Add mocked adapter contract tests and rerun npm.cmd test from backend. Both AI test files mock the SDK. The runner removes inherited OPENAI_ variables and disables local dotenv loading.
