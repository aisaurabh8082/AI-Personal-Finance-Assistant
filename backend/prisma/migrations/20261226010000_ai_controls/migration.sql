-- AlterTable
ALTER TABLE "ai_requests" ADD COLUMN     "cache_hit" BOOLEAN;

-- CreateTable
CREATE TABLE "ai_preferences" (
    "user_id" UUID NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "settings" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "ai_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "ai_cache" (
    "key" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "period" JSONB NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "context_version" TEXT NOT NULL,
    "schema_version" TEXT NOT NULL,
    "policy" TEXT NOT NULL,
    "insights" JSONB NOT NULL,
    "generated_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_cache_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ai_rates" (
    "user_id" UUID NOT NULL,
    "window" TEXT NOT NULL,
    "reset" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "ai_rates_pkey" PRIMARY KEY ("user_id","window")
);

-- CreateTable
CREATE TABLE "ai_reservations" (
    "request_id" UUID NOT NULL,
    "tokens" INTEGER NOT NULL,
    "usd" DECIMAL(38,18),
    "state" TEXT NOT NULL DEFAULT 'active',
    "key" TEXT NOT NULL,

    CONSTRAINT "ai_reservations_pkey" PRIMARY KEY ("request_id")
);

-- CreateTable
CREATE TABLE "ai_leases" (
    "key" TEXT NOT NULL,
    "owner" UUID NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_leases_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ai_circuits" (
    "provider" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'CLOSED',
    "failures" INTEGER NOT NULL DEFAULT 0,
    "until" TIMESTAMP(3),
    "trial" UUID,

    CONSTRAINT "ai_circuits_pkey" PRIMARY KEY ("provider")
);

-- CreateIndex
CREATE INDEX "ai_cache_user_id_expires_at_idx" ON "ai_cache"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "ai_cache_expires_at_idx" ON "ai_cache"("expires_at");

-- CreateIndex
CREATE INDEX "ai_reservations_key_state_idx" ON "ai_reservations"("key", "state");

-- CreateIndex
CREATE UNIQUE INDEX "ai_leases_owner_key" ON "ai_leases"("owner");

-- CreateIndex
CREATE INDEX "ai_leases_expires_at_idx" ON "ai_leases"("expires_at");

-- AddForeignKey
ALTER TABLE "ai_preferences" ADD CONSTRAINT "ai_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_cache" ADD CONSTRAINT "ai_cache_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_rates" ADD CONSTRAINT "ai_rates_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_reservations" ADD CONSTRAINT "ai_reservations_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "ai_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_leases" ADD CONSTRAINT "ai_leases_owner_fkey" FOREIGN KEY ("owner") REFERENCES "ai_reservations"("request_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Only accounts that have initialized AI settings need a revision fence.
CREATE FUNCTION invalidate_ai_context() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE account uuid;
BEGIN
  account := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  UPDATE ai_preferences SET revision = revision + 1 WHERE user_id = account;
  IF FOUND THEN DELETE FROM ai_cache WHERE user_id = account; END IF;
  IF TG_OP = 'UPDATE' AND OLD.user_id <> NEW.user_id THEN
    UPDATE ai_preferences SET revision = revision + 1 WHERE user_id = OLD.user_id;
    DELETE FROM ai_cache WHERE user_id = OLD.user_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER invalidate_ai AFTER INSERT OR UPDATE OR DELETE ON "transactions" FOR EACH ROW EXECUTE FUNCTION invalidate_ai_context();
CREATE TRIGGER invalidate_ai AFTER INSERT OR UPDATE OR DELETE ON "categories" FOR EACH ROW EXECUTE FUNCTION invalidate_ai_context();
CREATE TRIGGER invalidate_ai AFTER INSERT OR UPDATE OR DELETE ON "monthly_budgets" FOR EACH ROW EXECUTE FUNCTION invalidate_ai_context();
CREATE TRIGGER invalidate_ai AFTER INSERT OR UPDATE OR DELETE ON "category_budgets" FOR EACH ROW EXECUTE FUNCTION invalidate_ai_context();
CREATE TRIGGER invalidate_ai AFTER INSERT OR UPDATE OR DELETE ON "financial_goals" FOR EACH ROW EXECUTE FUNCTION invalidate_ai_context();
CREATE TRIGGER invalidate_ai AFTER INSERT OR UPDATE OR DELETE ON "goal_contributions" FOR EACH ROW EXECUTE FUNCTION invalidate_ai_context();
CREATE TRIGGER invalidate_ai AFTER INSERT OR UPDATE OR DELETE ON "notification_preferences" FOR EACH ROW EXECUTE FUNCTION invalidate_ai_context();
