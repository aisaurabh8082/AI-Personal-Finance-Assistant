BEGIN;

-- CreateEnum
CREATE TYPE "GoalCategory" AS ENUM ('VEHICLE', 'PROPERTY', 'TRAVEL', 'EMERGENCY_FUND', 'EDUCATION', 'RETIREMENT', 'WEDDING', 'BUSINESS', 'OTHER');

-- CreateEnum
CREATE TYPE "GoalPriority" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "GoalLifecycleStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "GoalContributionType" AS ENUM ('CONTRIBUTION', 'WITHDRAWAL');

-- CreateTable
CREATE TABLE "financial_goals" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "category" "GoalCategory" NOT NULL,
    "target_amount" DECIMAL(14,2) NOT NULL,
    "target_date" DATE NOT NULL,
    "priority" "GoalPriority" NOT NULL DEFAULT 'MEDIUM',
    "lifecycle_status" "GoalLifecycleStatus" NOT NULL DEFAULT 'ACTIVE',
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "financial_goals_target_positive" CHECK ("target_amount" > 0 AND "target_amount" <> 'NaN'::numeric),
    CONSTRAINT "financial_goals_name_nonblank" CHECK ("name" ~ '[^[:space:]]'),
    CONSTRAINT "financial_goals_archive_consistent" CHECK (("lifecycle_status" = 'ARCHIVED') = ("archived_at" IS NOT NULL)),
    CONSTRAINT "financial_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal_contributions" (
    "id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "GoalContributionType" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "contribution_date" DATE NOT NULL,
    "notes" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "goal_contributions_amount_positive" CHECK ("amount" > 0 AND "amount" <> 'NaN'::numeric),
    CONSTRAINT "goal_contributions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "financial_goals_user_id_lifecycle_status_idx" ON "financial_goals"("user_id", "lifecycle_status");

-- CreateIndex
CREATE INDEX "financial_goals_user_id_target_date_idx" ON "financial_goals"("user_id", "target_date");

-- CreateIndex
CREATE UNIQUE INDEX "financial_goals_id_user_id_key" ON "financial_goals"("id", "user_id");

-- CreateIndex
CREATE INDEX "goal_contributions_goal_id_contribution_date_idx" ON "goal_contributions"("goal_id", "contribution_date");

-- CreateIndex
CREATE INDEX "goal_contributions_user_id_contribution_date_idx" ON "goal_contributions"("user_id", "contribution_date");

-- AddForeignKey
ALTER TABLE "financial_goals" ADD CONSTRAINT "financial_goals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "goal_contributions" ADD CONSTRAINT "goal_contributions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "goal_contributions" ADD CONSTRAINT "goal_contributions_goal_id_user_id_fkey" FOREIGN KEY ("goal_id", "user_id") REFERENCES "financial_goals"("id", "user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
