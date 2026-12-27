import { prisma } from '../../../config/prisma';
import { budgetMetrics } from '../../../utils/budget';
import { currentDate, monthStart } from '../../../utils/month';
import { budgetAlerts } from '../../budget-alert.service';
import { listAtSnapshot, summary } from '../../goal.service';
import { compareValues, getSummary, previousRange, resolveRange, addDays, type Range } from '../../analytics.service';
import type { AnalyticsQuery } from '../../../validations/analytics.validation';
import { sections, type FinancialContext } from './schema';

export function reportingRange(query: AnalyticsQuery): Range {
  const range = resolveRange(query);
  // Existing custom resolution defaults to today. Bind the validated inclusive end here only.
  if (query.period === 'custom') {
    range.end = addDays(query.endDate!, 1);
    range.partial = query.endDate === currentDate();
  } else if (query.period === 'last_month' || query.period === 'last_year') {
    // On the first day of a month/year the resolver treats the boundary as today.
    range.end = monthStart(range.start.slice(0, 7), query.period === 'last_year' ? 12 : 1)
      .toISOString().slice(0, 10);
    range.partial = false;
  }
  const last = addDays(range.end, -1);
  range.months = (Number(last.slice(0, 4)) - Number(range.start.slice(0, 4))) * 12
    + Number(last.slice(5, 7)) - Number(range.start.slice(5, 7)) + 1;
  return range;
}

export const bounds = (range: Range) => ({ startInclusive: range.start, endExclusive: range.end });

export async function comparison(userId: string, range: Range, query: AnalyticsQuery,
  current: FinancialContext['financialSummary']) {
  const prior = previousRange(query, range);
  // Equal-length month comparisons can spill into the selection after a shorter month.
  // Let the context builder mark only this optional section unavailable.
  if (prior.end > range.start || prior.start >= prior.end)
    throw new RangeError('Comparison period overlaps the reporting period.');
  const previous = await getSummary(userId, prior);
  const values = (s: typeof current) => ({
    income: s.totalIncome, expenses: s.totalExpenses, netSavings: s.netSavings, savingsRate: s.savingsRate,
  });
  const changes = compareValues(range, prior, values(current), values(previous));
  return { hasHistory: previous.totalTransactionCount > 0,
    data: sections.financialComparison.parse({ ...changes, previousPeriod: bounds(prior) }) };
}

export async function goalSnapshot(userId: string, limit: number) {
  const snapshotDate = currentDate();
  const { totals, page } = await prisma.$transaction(async tx => {
    const totals = await summary(userId, tx, snapshotDate);
    const page = limit && totals.activeGoals ? await listAtSnapshot(tx, userId, {
      status: 'ACTIVE', includeArchived: false, page: 1, limit, sortBy: 'targetDate', sortOrder: 'asc',
    }, snapshotDate) : null;
    return { totals, page };
  }, { isolationLevel: 'RepeatableRead', maxWait: 10000, timeout: 15000 });
  return sections.goals.parse({
    ...totals, snapshotDate, overallProgress: totals.totalGoals ? Number(totals.overallProgress) : null,
    active: page?.goals.map(goal => ({ ...goal, progressPercentage: Number(goal.progressPercentage) })) ?? [],
  });
}

// Read all selected category-month pairs in one query. Clip expenses at both boundaries.
export async function categoryLimits(userId: string, range: Range) {
  const rows = await prisma.$queryRaw<{
    id: string; category: string; month: string; amount: import('../../../generated/prisma/client').Prisma.Decimal;
    spent: import('../../../generated/prisma/client').Prisma.Decimal;
  }[]>`SELECT b.id, b.category_id AS category, to_char(b.month,'YYYY-MM') AS month,
      b.amount, coalesce(sum(t.amount),0) AS spent
    FROM category_budgets b LEFT JOIN transactions t
      ON t.user_id = b.user_id AND t.category_id = b.category_id AND t.type = 'EXPENSE'
      AND t.transaction_date >= b.month AND t.transaction_date < b.month + interval '1 month'
      AND t.transaction_date >= ${range.start}::date AND t.transaction_date < ${range.end}::date
    WHERE b.user_id = ${userId}::uuid AND b.month >= date_trunc('month', ${range.start}::date)
      AND b.month < ${range.end}::date
    GROUP BY b.id ORDER BY b.month DESC, b.category_id`;
  return rows.map(row => {
    const metrics = budgetMetrics(row.amount, row.spent);
    const [alert] = budgetAlerts(row.month, null, [{
      ...metrics, id: row.id, categoryId: row.category, categoryName: '',
    }]);
    return { ...metrics, categoryId: row.category, month: row.month,
      utilization: Number(metrics.utilization), alert: alert?.severity ?? null };
  }).sort((a, b) => b.utilization - a.utilization);
}
