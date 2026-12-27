import { recordMilestones } from './goal-milestones';
import { prisma } from '../config/prisma';
import { Prisma, type FinancialGoal } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';
import { Decimal } from '../utils/financial-summary';
import { allocation, goalView, progress } from '../utils/goal';
import { currentDate } from '../utils/month';
import type { GoalInput, GoalPatch, GoalQuery } from '../validations/goal.validation';
import { appendEntry } from './ledger-entry';
import { withFinancialLock } from './financial-lock';

const sql = Prisma.sql;
type Tx = Prisma.TransactionClient;
type Ledger = { deposits: Prisma.Decimal, releases: Prisma.Decimal };
const conflict = (message: string) => createHttpError(message, 409);

function checkDate(date: string, today: string) {
  if (date < today) throw createHttpError('Invalid goal request', 400, { targetDate: ['Choose today or later'] });
}

export async function load(tx: Tx, userId: string, id: string) {
  const row = await tx.financialGoal.findUnique({ where: { id_userId: { id, userId } } });
  if (!row) throw createHttpError('Goal not found', 404);
  const sums = await tx.goalContribution.groupBy({
    by: ['type'], where: { userId, goalId: id }, _sum: { amount: true },
  });
  const total = (type: string) => sums.find(s => s.type === type)?._sum.amount ?? new Decimal(0);
  const allocated = allocation(total('CONTRIBUTION'), total('WITHDRAWAL'));
  if (row.lifecycleStatus === 'ARCHIVED' && !allocated.isZero()) throw conflict('Archived goal has an outstanding balance.');
  return { row, allocated };
}

export function details(userId: string, id: string) {
  return prisma.$transaction(async tx => {
    const { row, allocated } = await load(tx, userId, id);
    return goalView(row, allocated, currentDate());
  }, { isolationLevel: 'RepeatableRead' });
}

export function create(userId: string, input: GoalInput) {
  return withFinancialLock(userId, async tx => {
    const today = currentDate();
    checkDate(input.targetDate, today);
    const row = await tx.financialGoal.create({ data: {
      ...input, userId, description: input.description ?? null, targetDate: new Date(input.targetDate),
    } });
    return goalView(row, new Decimal(0), today);
  });
}

export function change(userId: string, id: string, action: GoalPatch | 'pause' | 'resume' | 'archive') {
  return withFinancialLock(userId, async tx => {
    const { row, allocated } = await load(tx, userId, id);
    const today = currentDate();
    const view = goalView(row, allocated, today);
    if (row.lifecycleStatus === 'ARCHIVED') {
      if (action === 'archive') return view;
      throw conflict('Archived goals cannot be changed.');
    }
    let data: Prisma.FinancialGoalUpdateInput;
    if (action === 'archive') {
      if (!allocated.isZero()) {
        await appendEntry(tx, userId, id, 'WITHDRAWAL', allocated, today, 'Savings released during goal archival.');
      }
      data = { lifecycleStatus: 'ARCHIVED', archivedAt: new Date() };
    } else if (action === 'pause' || action === 'resume') {
      if (action === 'pause' && view.effectiveStatus === 'COMPLETED') throw conflict('Completed goals cannot be paused.');
      const lifecycleStatus = action === 'pause' ? 'PAUSED' : 'ACTIVE';
      if (row.lifecycleStatus === lifecycleStatus) return view;
      data = { lifecycleStatus };
    } else {
      if (action.targetAmount && allocated.gt(action.targetAmount)) throw conflict('Target is below allocated savings.');
      if (action.targetDate && action.targetDate !== view.targetDate) checkDate(action.targetDate, today);
      data = {
        name: action.name ?? row.name, category: action.category ?? row.category,
        priority: action.priority ?? row.priority, targetAmount: action.targetAmount ?? row.targetAmount,
        targetDate: action.targetDate ? new Date(action.targetDate) : row.targetDate,
        description: action.description === undefined ? row.description : action.description,
      };
    }
    const updated = await tx.financialGoal.update({ where: { id_userId: { id, userId } }, data });
    if (!row.targetAmount.eq(updated.targetAmount)) {
      await recordMilestones(tx, updated, allocated, row.targetAmount, allocated);
    }
    return goalView(updated, action === 'archive' ? new Decimal(0) : allocated, today);
  });
}

// Keep derived predicates in PostgreSQL so pagination operates on the final order.
export function balances(userId: string, today: string, filters: Prisma.Sql) {
  return sql`WITH ledger AS (
    SELECT goal_id, sum(CASE WHEN type = 'CONTRIBUTION' THEN amount ELSE 0 END) AS deposits,
      sum(CASE WHEN type = 'WITHDRAWAL' THEN amount ELSE 0 END) AS releases
    FROM goal_contributions WHERE user_id = ${userId}::uuid GROUP BY goal_id
  ), balances AS (
    SELECT g.*, coalesce(deposits,0) AS deposits, coalesce(releases,0) AS releases,
      coalesce(deposits,0) - coalesce(releases,0) AS net
    FROM financial_goals g LEFT JOIN ledger l ON l.goal_id = g.id
    WHERE g.user_id = ${userId}::uuid ${filters}
  ), evaluated AS (
    SELECT *, CASE WHEN lifecycle_status = 'ARCHIVED' THEN 'ARCHIVED'
      WHEN net >= target_amount THEN 'COMPLETED' WHEN lifecycle_status = 'PAUSED' THEN 'PAUSED'
      WHEN target_date < ${today}::date THEN 'OVERDUE' ELSE 'ACTIVE' END AS effective
    FROM balances
  )`;
}

export async function list(userId: string, q: GoalQuery) {
  const today = currentDate();
  return prisma.$transaction(tx => listAtSnapshot(tx, userId, q, today), { isolationLevel: 'RepeatableRead' });
}

export async function listAtSnapshot(tx: Tx, userId: string, q: GoalQuery, today: string) {
  const filters = sql`
    ${q.includeArchived ? Prisma.empty : sql`AND lifecycle_status <> 'ARCHIVED'`}
    ${q.search ? sql`AND strpos(lower(g.name), lower(${q.search})) > 0` : Prisma.empty}
    ${q.category ? sql`AND category = ${q.category}::"GoalCategory"` : Prisma.empty}
    ${q.priority ? sql`AND priority = ${q.priority}::"GoalPriority"` : Prisma.empty}`;
  const order = { createdAt: sql`created_at`, targetDate: sql`target_date`,
    progress: sql`net::numeric(80,40) / target_amount` }[q.sortBy];
  const direction = q.sortOrder === 'asc' ? sql`ASC` : sql`DESC`;
  const { page, limit } = q;
  type Page = { total: number, invalid: boolean, id: string | null } & Ledger;
    // A left join keeps the count even when OFFSET goes beyond the last record.
    const rows = await tx.$queryRaw<Page[]>`${balances(userId, today, filters)},
      matches AS (SELECT * FROM evaluated ${q.status ? sql`WHERE effective = ${q.status}` : Prisma.empty}),
      stats AS (SELECT count(*)::int AS total, EXISTS(SELECT 1 FROM balances WHERE net < 0 OR (lifecycle_status = 'ARCHIVED' AND net <> 0)) AS invalid FROM matches)
      SELECT total, invalid, p.id, p.deposits, p.releases FROM stats LEFT JOIN (
        SELECT id, deposits, releases, ${order} AS sort_key FROM matches
        ORDER BY sort_key ${direction}, id LIMIT ${limit} OFFSET ${(page - 1) * limit}
      ) p ON true ORDER BY p.sort_key ${direction}, p.id`;
    if (rows[0]!.invalid) throw conflict('Inconsistent goal ledger. Reconciliation required.');
    const totalRecords = rows[0]!.total;
    const totalPages = Math.ceil(totalRecords / limit);
    const ids = rows.flatMap(r => r.id ? [r.id] : []);
    const records = await tx.financialGoal.findMany({ where: { userId, id: { in: ids } } });
    const byId = new Map<string, FinancialGoal>(records.map(g => [g.id, g]));
    const goals = rows.flatMap(r => r.id ? [goalView(byId.get(r.id)!, allocation(r.deposits, r.releases), today)] : []);
    return { goals, pagination: { currentPage: page, pageSize: limit, totalRecords, totalPages,
      hasNextPage: page < totalPages, hasPreviousPage: page > 1 && totalRecords > 0 } };
}

async function portfolio(userId: string, tx: Tx, today: string) {
  type Totals = Ledger & { target: Prisma.Decimal, remaining: Prisma.Decimal, income: Prisma.Decimal, expenses: Prisma.Decimal,
    invalid: boolean, active: number, completed: number, paused: number, overdue: number };
  const rows = await tx.$queryRaw<Totals[]>`${balances(userId, today, Prisma.empty)}
    SELECT count(*) FILTER (WHERE effective = 'ACTIVE')::int AS active,
      count(*) FILTER (WHERE effective = 'COMPLETED')::int AS completed,
      count(*) FILTER (WHERE effective = 'PAUSED')::int AS paused,
      count(*) FILTER (WHERE effective = 'OVERDUE')::int AS overdue,
      EXISTS(SELECT 1 FROM evaluated WHERE net < 0 OR (effective = 'ARCHIVED' AND net <> 0)) AS invalid,
      coalesce(sum(target_amount),0)::numeric AS target,
      coalesce(sum(deposits),0)::numeric AS deposits, coalesce(sum(releases),0)::numeric AS releases,
      coalesce(sum(greatest(0,target_amount-net)),0)::numeric AS remaining,
      (SELECT coalesce(sum(amount),0) FROM transactions WHERE user_id = ${userId}::uuid
        AND transaction_date <= ${today}::date AND type = 'INCOME') AS income,
      (SELECT coalesce(sum(amount),0) FROM transactions WHERE user_id = ${userId}::uuid
        AND transaction_date <= ${today}::date AND type = 'EXPENSE') AS expenses
    FROM evaluated WHERE effective <> 'ARCHIVED'`;
  const t = rows[0]!;
  if (t.invalid) throw conflict('Inconsistent goal ledger. Reconciliation required.');
  const allocated = allocation(t.deposits, t.releases);
  const recorded = new Decimal(t.income).minus(t.expenses);
  return {
    totalGoals: t.active + t.completed + t.paused + t.overdue,
    activeGoals: t.active, completedGoals: t.completed, pausedGoals: t.paused, overdueGoals: t.overdue,
    totalTargetAmount: t.target.toFixed(2),
    totalRemainingAmount: t.remaining.toFixed(2), overallProgress: progress(allocated, t.target),
    savings: {
      currency: 'INR', totalRecordedIncome: t.income.toFixed(2), totalRecordedExpenses: t.expenses.toFixed(2),
      totalAllocatedSavings: allocated.toFixed(2),
      totalRecordedSavings: recorded.toFixed(2), unallocatedSavings: Decimal.max(0, recorded.minus(allocated)).toFixed(2),
      allocationShortfall: Decimal.max(0, allocated.minus(Decimal.max(0, recorded))).toFixed(2),
    },
  };
}

export async function availableSavings(userId: string, tx: Tx = prisma, today = currentDate()) {
  return (await portfolio(userId, tx, today)).savings;
}

export async function summary(userId: string, tx: Tx = prisma, today = currentDate()) {
  const { savings, ...goals } = await portfolio(userId, tx, today);
  return { ...goals, ...savings };
}
