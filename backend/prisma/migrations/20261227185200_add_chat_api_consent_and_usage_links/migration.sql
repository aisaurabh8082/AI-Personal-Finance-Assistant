BEGIN;

ALTER TABLE "ai_preferences"
    ADD COLUMN "chat_consent_at" TIMESTAMP(3);

ALTER TABLE "ai_requests"
    ADD COLUMN "chat_conversation_id" UUID,
    ADD COLUMN "chat_message_id" UUID,
    ADD COLUMN "input_hash" VARCHAR(64);

CREATE INDEX "ai_requests_feature_status_created_at_idx"
    ON "ai_requests"("feature", "status", "created_at");

ALTER TABLE "ai_requests"
    ADD CONSTRAINT "ai_requests_chat_conversation_id_fkey"
    FOREIGN KEY ("chat_conversation_id") REFERENCES "chat_conversations"("id")
    ON DELETE SET NULL ON UPDATE RESTRICT;
ALTER TABLE "ai_requests"
    ADD CONSTRAINT "ai_requests_chat_message_id_fkey"
    FOREIGN KEY ("chat_message_id") REFERENCES "chat_messages"("id")
    ON DELETE SET NULL ON UPDATE RESTRICT;

COMMIT;
