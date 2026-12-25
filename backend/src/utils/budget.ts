import type { Prisma } from '../generated/prisma/client';
import { Decimal, percentage } from './financial-summary';

export function budgetMetrics(limit: Prisma.Decimal, expenses: Prisma.Decimal) {
  const amount = new Decimal(limit);
  const spent = new Decimal(expenses);
  if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2) throw new RangeError('Invalid budget amount');
  if (!spent.isFinite() || spent.lt(0) || spent.decimalPlaces() > 2) throw new RangeError('Invalid expenses');
  // Compare exact amounts before rounding the percentage for display.
  const status = spent.gt(amount) ? 'EXCEEDED' : spent.eq(amount) ? 'LIMIT_REACHED'
    : spent.times(5).gte(amount.times(4)) ? 'APPROACHING_LIMIT' : 'ON_TRACK';
  return {
    amount: amount.toFixed(2), spent: spent.toFixed(2), remaining: amount.minus(spent).toFixed(2),
    utilization: percentage(spent, amount), status,
  } as const;
}
