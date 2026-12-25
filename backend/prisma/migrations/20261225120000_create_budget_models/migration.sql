BEGIN;

-- CreateTable
CREATE TABLE "monthly_budgets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "monthly_budgets_amount_positive" CHECK ("amount" > 0 AND "amount" <> 'NaN'::numeric),
    CONSTRAINT "monthly_budgets_month_first_day" CHECK (isfinite("month") AND EXTRACT(DAY FROM "month") = 1),
    CONSTRAINT "monthly_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_budgets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "category_type" "TransactionType" NOT NULL DEFAULT 'EXPENSE',
    "month" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "category_budgets_amount_positive" CHECK ("amount" > 0 AND "amount" <> 'NaN'::numeric),
    CONSTRAINT "category_budgets_month_first_day" CHECK (isfinite("month") AND EXTRACT(DAY FROM "month") = 1),
    CONSTRAINT "category_budgets_expense_only" CHECK ("category_type" = 'EXPENSE'),
    CONSTRAINT "category_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "monthly_budgets_user_id_month_key" ON "monthly_budgets"("user_id", "month");

-- CreateIndex
CREATE INDEX "category_budgets_user_id_month_idx" ON "category_budgets"("user_id", "month");

-- CreateIndex
CREATE INDEX "category_budgets_category_id_idx" ON "category_budgets"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "category_budgets_user_id_category_id_month_key" ON "category_budgets"("user_id", "category_id", "month");

-- AddForeignKey
ALTER TABLE "monthly_budgets" ADD CONSTRAINT "monthly_budgets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "category_budgets" ADD CONSTRAINT "category_budgets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "category_budgets" ADD CONSTRAINT "category_budgets_category_id_user_id_category_type_fkey" FOREIGN KEY ("category_id", "user_id", "category_type") REFERENCES "categories"("id", "user_id", "type") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
