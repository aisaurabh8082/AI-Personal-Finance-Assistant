# AI chatbot database foundation

Task 2 established the persistent conversation/message schema and repositories
used by the authenticated chat API. Current route, consent, generation, and
usage-accounting behavior is documented in
[chatbot-api-and-service.md](./chatbot-api-and-service.md).

## Database schema

```mermaid
erDiagram
    User ||--o{ ChatConversation : owns
    ChatConversation ||--o{ ChatMessage : contains

    User {
        UUID id PK
    }
    ChatConversation {
        UUID id PK
        UUID user_id FK
        VARCHAR_120 title
        TIMESTAMP created_at
        TIMESTAMP updated_at
        TIMESTAMP last_message_at
    }
    ChatMessage {
        UUID id PK
        UUID conversation_id FK
        ChatMessageRole role
        TEXT content
        ChatMessageStatus status
        INTEGER sequence
        TIMESTAMP created_at
        TIMESTAMP updated_at
    }
```

IDs follow the existing UUID convention. `ChatConversation.user_id` references
`users.id`; `ChatMessage.conversation_id` references
`chat_conversations.id`. Both references use `ON DELETE CASCADE`, so an owned
conversation and its messages are erased together. Chat deletion does not delete
or rewrite AI request/attempt audit rows. The pre-existing `RESTRICT` references
from financial records and `ai_requests` to users remain unchanged; consequently
account deletion continues to be blocked while those records exist.

Conversation titles default to `New conversation`, are stored in a 120-character
column, and are trimmed with repeated whitespace collapsed by the repository.
Message roles are `USER` and `ASSISTANT`. Message statuses are `PENDING`,
`COMPLETED`, `FAILED`, and `CANCELLED`. The database check requires sequence
numbers to be positive.

## Indexes and ordering

| Index | Purpose |
| --- | --- |
| `chat_conversations(user_id, updated_at DESC, id DESC)` | Owner-filtered history, recent activity, stable page ordering |
| `chat_conversations(user_id, last_message_at DESC, id DESC)` | Recent-message activity lookup |
| Unique `chat_messages(conversation_id, sequence)` | Conversation-local order and duplicate-sequence prevention |

Conversations are returned by `updated_at DESC, id DESC`, which makes ordering
stable when timestamps tie. Messages are returned by ascending sequence. Their
sequence allocation runs in a database transaction: it locks the owner-matched
conversation row with `SELECT ... FOR UPDATE`, reads the current maximum, inserts
the next sequence, and updates conversation activity before commit. Competing
repository writes to the same conversation serialize on that row. The unique
index and positive-sequence check remain the database-level guardrails.
Conversation pages are capped at 50 rows and message pages at 100 rows; offsets
are bounded. Latest-message retrieval also has a validated limit.

## Repository architecture and isolation

- `chat-conversation.repository.ts` provides create, owner-scoped get/list/search,
  rename, activity update, and delete operations.
- `chat-message.repository.ts` provides user-message and pending-assistant
  creation, assistant completion/failure/cancellation, owner-checked reads,
  pagination, and latest-message retrieval.
- `chat.validation.ts` normalizes conversation titles and validates message text.

Every repository operation takes the authenticated owner ID separately from
record IDs. Callers must pass the server-side authenticated identity (for
example, the existing `req.userId`); never accept an owner ID from request data.
Conversation lookups, writes, searches, deletes and message ownership checks
include that owner in database operations. Missing and non-owned conversations
have the same not-found response. Message roles are fixed by the creation
methods; there is no generic method that accepts arbitrary roles or persists
system prompts.

Message content is limited by `CHAT_MESSAGE_MAX_LENGTH` (default 20,000
UTF-16 code units; allowed configuration is 1–100,000). User messages and
completed assistant messages cannot be empty. Pending assistant messages may be
empty for a not-yet-produced response; failed/cancelled assistant messages may
also have no content. Only pending assistant messages transition to a terminal
status. Completion requires validated non-empty content.

Validation rejects a set of recognizable credential patterns, SSNs, Indian PAN
and Aadhaar-like formatted identifiers, and Luhn-valid payment-card numbers.
Automated detection is heuristic and cannot identify every type, encoding, or
paraphrase of sensitive information. Do not treat it as a substitute for user
guidance or security controls. Message/title values and request bodies must not
be logged. The chat repository stores only the supplied message content; it
does not store provider responses, prompts, credentials, or tokens.

## Privacy, deletion, and retention

Titles and messages are sensitive financial information. The repository's
conversation deletion operation is owner-scoped; the database cascades its
messages. There is no user-facing deletion, export, or retention-settings API in
this task. A later privacy feature should provide clear conversation deletion
and retention controls, explain retention periods, and define account export
and deletion behavior.

The application does not implement application-level encryption for these
records, and deployment encryption settings have not been verified. Operators
must verify encryption in transit to PostgreSQL and at rest for the database,
replicas, snapshots, and backups. The current API supports owner-scoped
conversation deletion and stores AI usage associations with `SET NULL`, so
usage/billing audit rows remain after chat deletion. Backup retention and secure
backup deletion are separate operational policies; deleting a live conversation
does not retroactively erase retained backups. Export and user-configurable
retention controls are not provided.

## AI usage tracking integration

Chat requests reuse the existing `AIRequestRecord` / `AIAttempt` tracking and
pricing workflow rather than adding a second token or cost ledger. The
`20261227185200_add_chat_api_consent_and_usage_links` migration adds nullable
conversation/message references and an HMAC input fingerprint. Its `SET NULL`
foreign keys preserve usage and billing audit rows when chat data is deleted.
Usage records do not store raw provider responses or message content.

## Migration and verification

The additive migration is
`backend/prisma/migrations/20261227172000_add_chatbot_models/migration.sql`.
It creates two enums, two new tables, their indexes/check/foreign keys. It does
not modify or drop existing tables, and it does not change user, financial, or
AI usage data.

The migration SQL should be reviewed before deployment. Validate and generate
with:

```powershell
npm --prefix backend run db:validate
npm --prefix backend run db:generate
```

`npm --prefix backend test` uses a disposable, independently verified local
PostgreSQL cluster, applies all migrations, and runs the repository integration
tests against that database. It never uses the development `DATABASE_URL`.
Do not run `migrate reset` or other destructive recovery commands. Before
deploying to a manually selected database, verify its target, backups, and
migration history; stop and investigate if Prisma reports drift or a conflict.

For manual verification on an explicitly selected database after migration:

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('chat_conversations', 'chat_messages')
ORDER BY table_name;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('chat_conversations', 'chat_messages')
ORDER BY tablename, indexname;

SELECT conrelid::regclass AS table_name, conname, confrelid::regclass AS referenced_table,
       confdeltype
FROM pg_constraint
WHERE conname IN ('chat_conversations_user_id_fkey', 'chat_messages_conversation_id_fkey')
ORDER BY conname;
```

`confdeltype = 'c'` denotes the intended cascade delete. Verify existing tables
and row counts before and after deployment as part of the target database's
change-control process.

## Future Chat API integration points

The current authenticated API calls these repository methods using only the
server-side user ID. A later streaming implementation may build on the pending
assistant and terminal transition methods, but must define partial-output,
disconnect, and recovery semantics separately. It must not persist system
instructions or provider transport payloads.
