import type { GoalContribution, GoalContributionType, Prisma } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';

export function entryView({ id, goalId, type, amount, contributionDate, notes, createdAt }: GoalContribution) {
  return { id, goalId, type, amount: amount.toFixed(2), contributionDate: contributionDate.toISOString().slice(0, 10),
    notes, createdAt: createdAt.toISOString() };
}

// Call only while holding the owner's financial lock. PostgreSQL now() can predate a lock wait.
export async function appendEntry(tx: Prisma.TransactionClient, userId: string, goalId: string,
  type: GoalContributionType, amount: Prisma.Decimal, day: string, notes: string | null) {
  const contributionDate = new Date(day);
  const last = await tx.goalContribution.findFirst({
    where: { goalId, userId, contributionDate }, orderBy: { createdAt: 'desc' }, select: { createdAt: true },
  });
  const createdAt = new Date(Math.max(Date.now(), (last?.createdAt.getTime() ?? 0) + 1));
  const entry = await tx.goalContribution.create({ data: {
    userId, goalId, contributionDate, type, amount, notes, createdAt,
  } });
  if (type === 'WITHDRAWAL') {
    const invalid = await tx.$queryRaw<{ net: Prisma.Decimal }[]>`
      SELECT net FROM (
        SELECT sum(CASE WHEN type = 'CONTRIBUTION' THEN amount ELSE -amount END)
          OVER (ORDER BY contribution_date, created_at, id ROWS UNBOUNDED PRECEDING) AS net
        FROM goal_contributions WHERE goal_id = ${goalId}::uuid AND user_id = ${userId}::uuid
      ) history WHERE net < 0 LIMIT 1`;
    if (invalid.length) throw createHttpError('Withdrawal would leave a negative historical balance.', 409,
      { code: ['INVALID_HISTORICAL_BALANCE'] });
  }
  return entryView(entry);
}
