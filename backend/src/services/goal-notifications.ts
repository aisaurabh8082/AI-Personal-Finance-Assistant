import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';
import { currentDate } from '../utils/month';
import { progress } from '../utils/goal';
import { balances, summary, availableSavings } from './goal.service';

type Preview = {
  id: string, name: string, targetDate: string, effectiveStatus: string, priority: string,
  targetAmount: Prisma.Decimal, allocatedSavings: Prisma.Decimal,
};

export function goalOverview(userId: string) {
  return prisma.$transaction(async tx => {
    const today = currentDate();
    const totals = await summary(userId, tx, today);
    const rows = await tx.$queryRaw<Preview[]>`${balances(userId, today, Prisma.empty)}
      SELECT id, name, target_date::text AS "targetDate", effective AS "effectiveStatus", priority::text,
        target_amount AS "targetAmount", net AS "allocatedSavings"
      FROM evaluated WHERE effective <> 'ARCHIVED'
      ORDER BY CASE WHEN effective IN ('ACTIVE','OVERDUE') AND target_date <= ${today}::date + 30 THEN 0
                    WHEN effective = 'ACTIVE' THEN 1 WHEN effective = 'PAUSED' THEN 2 ELSE 3 END,
        CASE WHEN target_date <= ${today}::date + 30 THEN target_date END, evaluated.priority, target_date, id
      LIMIT 4`;
    return { ...totals, preview: rows.map(row => ({ ...row,
      targetAmount: row.targetAmount.toFixed(2), allocatedSavings: row.allocatedSavings.toFixed(2),
      progressPercentage: progress(row.allocatedSavings, row.targetAmount),
    })) };
  }, { isolationLevel: 'RepeatableRead' });
}

export function deadlineStage(today: string, target: string) {
  const days = (Date.parse(target) - Date.parse(today)) / 86400000;
  if (days > 30) return;
  if (days < 0) return { stage: 'OVERDUE', severity: 'CRITICAL', label: 'Overdue' };
  if (days === 0) return { stage: 'TODAY', severity: 'CRITICAL', label: 'Due today' };
  return { stage: days <= 7 ? 'WEEK' : days <= 15 ? 'FORTNIGHT' : 'MONTH',
    severity: days <= 15 ? 'WARNING' : 'INFO', label: 'Due in ' + days + (days === 1 ? ' day' : ' days') };
}

export function goalNotifications(userId: string) {
  return prisma.$transaction(async tx => {
    const today = currentDate();
    const { allocationShortfall } = await availableSavings(userId, tx, today);
    const deadlines = await tx.$queryRaw<{ id: string, name: string, target: string, remaining: Prisma.Decimal }[]>`
      ${balances(userId, today, Prisma.empty)}
      SELECT id, name, target_date::text AS target, target_amount - net AS remaining
      FROM evaluated WHERE effective IN ('ACTIVE','OVERDUE') AND target_date <= ${today}::date + 30
      ORDER BY target_date, id`;
    const alerts = deadlines.map(({ id, name, target, remaining }) => {
      const { stage, severity, label } = deadlineStage(today, target)!;
      return { id: 'deadline:' + id + ':' + target + ':' + stage, kind: 'DEADLINE', stage,
        severity, goalId: id, title: name, message: label + ' (' + target + ')',
        targetDate: target, remainingAmount: remaining.toFixed(2) };
    });
    const shortfall = allocationShortfall === '0.00' ? [] : [{
      id: 'allocation-shortfall', kind: 'SHORTFALL', severity: 'CRITICAL', allocationShortfall,
      title: 'Allocation shortfall', message: 'Recorded savings cannot cover existing goal allocations.',
    }];
    const milestones = await tx.goalMilestone.findMany({
      where: { userId, achievedAt: { not: null } }, include: { goal: { select: { name: true } } },
      orderBy: [{ achievedAt: 'desc' }, { milestonePercentage: 'desc' }, { id: 'asc' }], take: 20,
    });
    return { alerts: [...shortfall, ...alerts], achievements: milestones.map(row => ({
      id: row.id, kind: 'MILESTONE', severity: 'ACHIEVEMENT', goalId: row.goalId,
      title: row.goal.name, message: row.milestonePercentage === 100 ? 'Goal completed!' : row.milestonePercentage + '% reached!',
      milestonePercentage: row.milestonePercentage, achievedAt: row.achievedAt,
      allocatedAmountAtAchievement: row.allocatedAmountAtAchievement.toFixed(2),
      targetAmountAtAchievement: row.targetAmountAtAchievement.toFixed(2),
    })) };
  }, { isolationLevel: 'RepeatableRead' });
}
