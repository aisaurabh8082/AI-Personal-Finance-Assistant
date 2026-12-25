BEGIN;
CREATE TABLE "goal_receipts" (
    "user_id" UUID NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "entry_id" UUID NOT NULL,
    "response" JSONB NOT NULL,
    CONSTRAINT "goal_receipts_pkey" PRIMARY KEY ("user_id", "key"),
    CONSTRAINT "goal_receipts_entry_id_fkey" FOREIGN KEY ("entry_id")
        REFERENCES "goal_contributions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "goal_receipts_entry_id_key" ON "goal_receipts"("entry_id");
COMMIT;
