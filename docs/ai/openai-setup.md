# OpenAI connection check

The official OpenAI SDK is a backend dependency. From the repository root in Windows PowerShell, run the following with Node.js and PostgreSQL available.

```powershell
Set-Location backend
npm.cmd ci
npm.cmd ls openai
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

For an existing installation with dependencies already installed, skip npm ci. Configure the existing database, JWT secret and frontend origin as described in [backend authentication](../../backend/AUTH.md). Use a local development database with the project migrations applied.

## Configure backend/.env

| Setting | Default | Meaning |
| --- | --- | --- |
| OPENAI_ENABLED | false | Only lowercase true enables calls |
| OPENAI_API_KEY | blank | Backend project secret |
| OPENAI_MODEL | blank | Exact model ID available to the project |
| OPENAI_TIMEOUT_MS | 30000 | Positive integer milliseconds per attempt, up to 2147483647 |
| OPENAI_MAX_RETRIES | 0 | Integer from 0 through 5 |
| OPENAI_MAX_OUTPUT_TOKENS | 100 | Positive integer output cap |

Follow the [OpenAI quickstart](https://developers.openai.com/api/docs/quickstart/) to create a secret in the [API keys dashboard](https://platform.openai.com/api-keys) for the intended project. Save it only in the backend environment. Choose a [text model](https://developers.openai.com/api/docs/models/) supporting the Responses API and your output cap. Set both values before enabling. Restart after edits. Invalid settings leave the rest of the application available.

Never put secrets in VITE_ variables, frontend code, source control, screenshots or shared logs. Rotate exposed keys. The server disables SDK logging and uses the official API host. No startup request or automatic browser check runs.

## Start and authenticate

In the backend terminal run

```powershell
$env:NODE_ENV = 'development'
npm.cmd run dev
```

Optionally run npm.cmd run dev in frontend in another terminal with its dependencies installed. The checks below only require the backend. In a separate PowerShell window, use an existing local account and match PORT and FRONTEND_ORIGIN exactly.

```powershell
$base = 'http://localhost:5000/api'
$headers = @{ Origin = 'http://localhost:5173' }
$cred = Get-Credential -Message 'Enter your local app email and password'
$login = @{ email = $cred.UserName; password = $cred.GetNetworkCredential().Password } | ConvertTo-Json
Invoke-RestMethod "$base/auth/login" -Method Post -Headers $headers -ContentType 'application/json' -Body $login -SessionVariable session | Out-Null
Remove-Variable login,cred
Invoke-RestMethod "$base/ai/status" -WebSession $session
```

GET /api/ai/status returns HTTP 200 with status "success" and data containing enabled and configured booleans. Configured indicates local validation only. It does not check access or spend credits.

## Optional paid check

Only run this command when you intend to spend API credits.

```powershell
(Invoke-RestMethod "$base/ai/test-connection" -Method Post -Headers $headers -WebSession $session -ContentType 'application/json' -Body '{}').data
```

POST /api/ai/test-connection accepts only an empty JSON object and no query parameters. It sends “Reply with the single word CONNECTED.” with store set to false. No account or financial data is sent. HTTP 200 returns status "success" and data with connected (true), model, text (CONNECTED), inputTokens, outputTokens, totalTokens and responseTimeMs. Missing usage counters are null.

Each allowed test makes one logical request through the [centralized AI service](centralized-ai-service.md). Keep retries at zero for one SDK attempt. Retries can add requests and latency. Review [pricing](https://openai.com/api/pricing/) and project usage before testing. An incomplete response can still consume tokens. The in-memory limit allows three attempts per authenticated account per minute per server process, including disabled or misconfigured attempts. Restarting clears the limit.

## Troubleshooting

Errors contain status "error" and message. AI-specific failures also include code.

- 401 means log in again. For 403 check Origin and NODE_ENV (AI_DEV_ONLY). For 415 use JSON. For 400 AI_INVALID_INPUT remove overrides.
- 503 AI_DISABLED or AI_NOT_CONFIGURED means check the six settings and restart.
- 502 OPENAI_INVALID_KEY or OPENAI_MODEL_UNAVAILABLE means verify the project key, permissions and model ID.
- 503 OPENAI_QUOTA means check billing and project limits. For 429 AI_TEST_LIMIT or OPENAI_RATE_LIMIT wait before retrying.
- 504 OPENAI_TIMEOUT or 502 OPENAI_NETWORK means check connectivity and timeout.
- 502 OPENAI_INCOMPLETE or OPENAI_INVALID_RESPONSE means no complete, exact confirmation was received. Check model and output budget. For OPENAI_ERROR check provider availability and request settings.

Run npm.cmd test in backend for isolated PostgreSQL tests and mocked SDK checks. No real key is required.
