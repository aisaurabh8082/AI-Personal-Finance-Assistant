# AI chat API and service

This feature adds authenticated conversation endpoints, consent controls, and
server-side orchestration on the existing AI usage infrastructure. It does not
add streaming, function calling, retrieval, or account-data access.

## API

All routes are mounted at `/api/chat`, require the existing HttpOnly session
cookie, enforce the existing trusted-origin write protection, and return
`Cache-Control: no-store`. The owner ID comes only from the verified
session; request bodies have no `userId` field.

| Method and path | Behavior |
| --- | --- |
| `GET /status` | Read configuration, consent, history availability, message/output limits, and remaining generations. Does not probe the provider. |
| `POST /consent` | Record explicit consent using `{ "accept": true }`. |
| `DELETE /consent` | Revoke consent for future requests. |
| `GET /conversations?page=&pageSize=&search=` | List/search only the owner's conversations with bounded pagination. |
| `POST /conversations` | Create an owner-scoped conversation, optionally with a normalized title. |
| `GET /conversations/:id` | Retrieve an owned conversation or return the same not-found response for missing/non-owned IDs. |
| `PATCH /conversations/:id` | Rename an owned conversation. |
| `DELETE /conversations/:id` | Delete an owned conversation and its messages; AI usage audit records are retained. |
| `GET /conversations/:id/messages?page=&pageSize=` | Retrieve ordered, bounded pages from an owned conversation. |
| `POST /conversations/:id/messages` | Submit `{ "content": "...", "clientRequestId": "<uuid>" }`; records the exchange before invoking the provider. |

Conversation pages have a maximum page size of 50; message pages have a
maximum page size of 100. Invalid page parameters, oversized titles/messages,
empty input, unknown fields, and malformed UUIDs are rejected. The server
returns safe error codes/messages and does not expose provider response bodies
or another user's record existence.

## Request lifecycle and usage accounting

Before generation, the service verifies the owner, current consent, AI
configuration, and admission limits. The conversation row is locked while a
transaction creates the pending AI request, usage reservation, completed user
message, pending assistant message, and updated conversation activity. The
user's preference is rechecked under the same user-row lock used by consent
changes, so a concurrent revocation cannot be bypassed.

The client submission UUID becomes the existing `AIRequestRecord.id`. A keyed
HMAC fingerprint (`input_hash`) is used for idempotency without storing the
input text in usage metadata. The request points to the conversation and
assistant message and records prompt template `chat` with version `1.0.0`.
Token counts, provider/model, duration, and cost are tracked through the
existing `AIRequestRecord` / `AIAttempt` / reservation workflow; no parallel
token or cost ledger is created. The prompt, raw provider response, and API
credentials are not written into usage records or logs.

The provider is called only after the database transaction commits, through
the centralized AI service. Chat requests do not retry automatically. On a
confirmed result the pending assistant row becomes `COMPLETED`; failures and
cancellations transition it to `FAILED` or `CANCELLED`. A repeated completed
request with the same owner, conversation, UUID, and input fingerprint returns
the saved exchange without another provider call. Reusing the UUID with
different content is rejected.

If a process stops after provider work may have started, a later chat request
recovery marks the accounting outcome unknown when an attempt exists and does
not regenerate the response. This conservative state may require normal
usage-accounting reconciliation before further generation. The frontend does
not automatically retry or resubmit messages.

## Consent, privacy, and deletion

Consent is stored as `AIPreference.chatConsentAt`. History and deletion remain
available without AI consent. The client presents a notice that titles/messages
are stored in the account database and messages sent for generation are
processed by the configured AI provider. The notice warns against entering
credentials and sensitive identifiers. Consent can be revoked for future
requests; this does not retroactively revoke a request already admitted.

Conversation titles and messages are sensitive financial information. The
service uses the existing cookie/session and database ownership checks and
does not log chat content. Sensitive-data detection is heuristic and cannot
identify every type, encoding, or paraphrase of sensitive information.
Application-level encryption is not implemented or verified. Operators must
verify encryption in transit and at rest for the database, replicas, snapshots,
and backups. Deleting a conversation removes its live conversation/messages;
the nullable links on AI usage records are set to `NULL` so billing/audit rows
survive. Backup removal follows the separately configured backup-retention
policy. User-facing export and retention controls are not provided here.

## Database migration

The Task 3 additive migration is
`backend/prisma/migrations/20261227185200_add_chat_api_consent_and_usage_links/migration.sql`.
It adds the consent timestamp, nullable usage-to-chat associations, input
fingerprint, and an AI-request index. It does not drop/recreate existing
tables. Review its SQL and target database/migration history before deployment;
do not use `migrate reset` to resolve drift.

```powershell
npm --prefix backend run db:validate
npm --prefix backend run db:generate
npm --prefix backend test
```

`backend test` provisions a disposable PostgreSQL cluster and applies
migrations there. It blocks OpenAI network access and uses no development
database URL. The migration remains unapplied to the development database
unless separately deployed by an operator.

To inspect deployed consent/association fields without changing data:

```sql
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND ((table_name = 'ai_preferences' AND column_name = 'chat_consent_at')
    OR (table_name = 'ai_requests' AND column_name IN
      ('chat_conversation_id', 'chat_message_id', 'input_hash')))
ORDER BY table_name, ordinal_position;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'ai_requests'
  AND indexname = 'ai_requests_feature_status_created_at_idx';
```

## Future integration points

The current API/service boundary can support a separate streaming design later:
create the pending assistant message, emit validated text chunks without
persisting provider transport payloads, then use the existing terminal status
transitions. Streaming must add explicit disconnect/recovery and partial-output
semantics; it is not implemented here. Any future account-aware answers require
a separately authorized financial-context design and must not imply that this
general-education chatbot can inspect balances or transactions.
