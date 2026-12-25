BEGIN;
-- AlterTable
ALTER TABLE "notification_preferences" ADD COLUMN     "goal_deadline_notifications_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "goal_deadline_sound_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "goal_milestone_notifications_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "goal_milestone_sound_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "goal_shortfall_notifications_enabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "goal_milestones" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "milestone_percentage" INTEGER NOT NULL,
    "achieved_at" TIMESTAMP(3),
    "allocated_amount_at_achievement" DECIMAL(14,2) NOT NULL,
    "target_amount_at_achievement" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "goal_milestones_valid_threshold" CHECK ("milestone_percentage" IN (25, 50, 75, 100)),
    CONSTRAINT "goal_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "goal_milestones_user_id_achieved_at_idx" ON "goal_milestones"("user_id", "achieved_at");

-- CreateIndex
CREATE UNIQUE INDEX "goal_milestones_goal_id_milestone_percentage_key" ON "goal_milestones"("goal_id", "milestone_percentage");

-- AddForeignKey
ALTER TABLE "goal_milestones" ADD CONSTRAINT "goal_milestones_goal_id_user_id_fkey" FOREIGN KEY ("goal_id", "user_id") REFERENCES "financial_goals"("id", "user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Seed existing thresholds without inventing a historical timestamp.
INSERT INTO goal_milestones (id, user_id, goal_id, milestone_percentage,
    allocated_amount_at_achievement, target_amount_at_achievement)
SELECT gen_random_uuid(), g.user_id, g.id, threshold, l.net, g.target_amount
FROM financial_goals g
JOIN (SELECT goal_id, user_id, SUM(CASE WHEN type = 'CONTRIBUTION' THEN amount ELSE -amount END) AS net
      FROM goal_contributions GROUP BY goal_id, user_id) l
  ON l.goal_id = g.id AND l.user_id = g.user_id
CROSS JOIN (VALUES (25), (50), (75), (100)) AS milestones(threshold)
WHERE l.net * 100 >= g.target_amount * threshold;
COMMIT;
