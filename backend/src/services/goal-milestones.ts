import type { FinancialGoal, Prisma } from '../generated/prisma/client';
import { Decimal } from '../utils/financial-summary';

export function reached(allocated: Prisma.Decimal, target: Prisma.Decimal, threshold: number) {
  return new Decimal(allocated).times(100).gte(new Decimal(target).times(threshold));
}

// Invoked inside the same owner lock and transaction as the balance or target change.
export async function recordMilestones(tx: Prisma.TransactionClient, goal: FinancialGoal,
  allocated: Prisma.Decimal, oldTarget: Prisma.Decimal, oldAllocated: Prisma.Decimal) {
  const now = new Date();
  const data = [25, 50, 75, 100].flatMap(milestonePercentage => {
    const baseline = reached(oldAllocated, oldTarget, milestonePercentage);
    if (!baseline && !reached(allocated, goal.targetAmount, milestonePercentage)) return [];
    return [{ userId: goal.userId, goalId: goal.id, milestonePercentage,
      achievedAt: baseline ? null : now, allocatedAmountAtAchievement: baseline ? oldAllocated : allocated,
      targetAmountAtAchievement: baseline ? oldTarget : goal.targetAmount }];
  });
  if (data.length) await tx.goalMilestone.createMany({ data, skipDuplicates: true });
}
