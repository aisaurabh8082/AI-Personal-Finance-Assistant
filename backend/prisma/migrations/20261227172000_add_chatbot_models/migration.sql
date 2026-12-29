BEGIN;

CREATE TYPE "ChatMessageRole" AS ENUM ('USER', 'ASSISTANT');
CREATE TYPE "ChatMessageStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED');

CREATE TABLE "chat_conversations" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL DEFAULT 'New conversation',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "last_message_at" TIMESTAMP(3),

    CONSTRAINT "chat_conversations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chat_messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "role" "ChatMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "status" "ChatMessageStatus" NOT NULL,
    "sequence" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chat_messages_sequence_positive_check" CHECK ("sequence" > 0)
);

CREATE INDEX "chat_conversations_user_id_updated_at_id_idx"
    ON "chat_conversations"("user_id", "updated_at" DESC, "id" DESC);
CREATE INDEX "chat_conversations_user_id_last_message_at_id_idx"
    ON "chat_conversations"("user_id", "last_message_at" DESC, "id" DESC);
CREATE UNIQUE INDEX "chat_messages_conversation_id_sequence_key"
    ON "chat_messages"("conversation_id", "sequence");

ALTER TABLE "chat_conversations"
    ADD CONSTRAINT "chat_conversations_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE "chat_messages"
    ADD CONSTRAINT "chat_messages_conversation_id_fkey"
    FOREIGN KEY ("conversation_id") REFERENCES "chat_conversations"("id")
    ON DELETE CASCADE ON UPDATE RESTRICT;

COMMIT;
