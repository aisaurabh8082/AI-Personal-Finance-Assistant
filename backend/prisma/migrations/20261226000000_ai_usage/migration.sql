-- CreateTable
CREATE TABLE "ai_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "feature" TEXT NOT NULL,
    "template_id" TEXT,
    "template_version" TEXT,
    "schema_version" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error_code" TEXT,
    "duration_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC'::text, CURRENT_TIMESTAMP),
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "ai_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_attempts" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "response_id" TEXT,
    "actual_model" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error_code" TEXT,
    "duration_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC'::text, CURRENT_TIMESTAMP),
    "completed_at" TIMESTAMP(3),
    "input_tokens" INTEGER,
    "cached_input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "reasoning_tokens" INTEGER,
    "total_tokens" INTEGER,
    "input_usd" DECIMAL(38,18),
    "output_usd" DECIMAL(38,18),
    "cost_usd" DECIMAL(38,18),
    "cost_inr" DECIMAL(50,26),
    "pricing_version" TEXT,
    "snapshot" JSONB,

    CONSTRAINT "ai_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_prices" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "dimension" TEXT NOT NULL DEFAULT 'standard-text',
    "starts" TIMESTAMP(3) NOT NULL,
    "ends" TIMESTAMP(3),
    "input" DECIMAL(24,12) NOT NULL,
    "cached" DECIMAL(24,12),
    "output" DECIMAL(24,12) NOT NULL,
    "fx" DECIMAL(16,8),
    "fx_source" TEXT,
    "fx_date" TIMESTAMP(3),

    CONSTRAINT "ai_prices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_requests_user_id_created_at_id_idx" ON "ai_requests"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "ai_requests_feature_created_at_idx" ON "ai_requests"("feature", "created_at");

-- CreateIndex
CREATE INDEX "ai_requests_model_created_at_idx" ON "ai_requests"("model", "created_at");

-- CreateIndex
CREATE INDEX "ai_requests_status_created_at_idx" ON "ai_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "ai_attempts_actual_model_created_at_idx" ON "ai_attempts"("actual_model", "created_at");

-- CreateIndex
CREATE INDEX "ai_attempts_status_created_at_idx" ON "ai_attempts"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_attempts_request_id_number_key" ON "ai_attempts"("request_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "ai_attempts_provider_response_id_key" ON "ai_attempts"("provider", "response_id");

-- CreateIndex
CREATE INDEX "ai_prices_provider_model_starts_idx" ON "ai_prices"("provider", "model", "starts");

-- CreateIndex
CREATE UNIQUE INDEX "ai_prices_provider_model_version_key" ON "ai_prices"("provider", "model", "version");

-- AddForeignKey
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_attempts" ADD CONSTRAINT "ai_attempts_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "ai_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
