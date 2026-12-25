import type { FinancialGoal, Prisma } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';
import { Decimal, percentage } from './financial-summary';

export function allocation(contributions: Prisma.Decimal, withdrawals: Prisma.Decimal) {
  const net = new Decimal(contributions).minus(withdrawals);
  if (!net.isFinite() || net.isNegative() && !net.isZero()) {
    throw createHttpError('Inconsistent goal ledger. Reconciliation required.', 409);
  }
  return net;
}

export function progress(allocated: Prisma.Decimal, target: Prisma.Decimal) {
  return target.isZero() ? '0.00' : percentage(allocated, target);
}

export function periods(today: string, deadline: string) {
  if (deadline < today) return 0;
  const start = new Date(today);
  const end = new Date(deadline);
  const months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth();
  // A shorter month clamps the anniversary to its last day, so no later day is possible.
  return Math.max(1, months + Number(end.getUTCDate() > start.getUTCDate()));
}

export function goalView(row: FinancialGoal, allocated: Prisma.Decimal, today: string) {
  const { id, name, description, category, targetAmount, priority, lifecycleStatus, createdAt, updatedAt, archivedAt } = row;
  const targetDate = row.targetDate.toISOString().slice(0, 10);
  const remaining = Decimal.max(0, new Decimal(targetAmount).minus(allocated));
  const effectiveStatus = lifecycleStatus === 'ARCHIVED' ? 'ARCHIVED'
    : allocated.gte(targetAmount) ? 'COMPLETED' : lifecycleStatus === 'PAUSED' ? 'PAUSED'
    : targetDate < today ? 'OVERDUE' : 'ACTIVE';
  const monthsRemaining = periods(today, targetDate);
  const requiredMonthlySavings = effectiveStatus === 'COMPLETED' ? '0.00'
    : effectiveStatus === 'ACTIVE' ? remaining.div(monthsRemaining).toFixed(2, Decimal.ROUND_CEIL) : null;
  return {
    id, name, description, category, priority, targetDate, lifecycleStatus, effectiveStatus,
    createdAt, updatedAt, archivedAt, monthsRemaining, requiredMonthlySavings,
    targetAmount: targetAmount.toFixed(2), allocatedSavings: allocated.toFixed(2),
    remainingAmount: remaining.toFixed(2), progressPercentage: progress(allocated, targetAmount),
  };
}
