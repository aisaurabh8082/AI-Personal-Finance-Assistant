import { budgetAlerts } from './budget-alert.service';
import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';
import { monthStart } from '../utils/month';
import { Decimal } from '../utils/financial-summary';
import { budgetMetrics } from '../utils/budget';
import type { BudgetInput, BudgetKind } from '../validations/budget.validation';
import { checkCategory, categorySelect } from './category.service';

const select = { id: true, month: true, amount: true } as const;
const categoryFields = { ...select, categoryId: true } as const;
const missing = () => createHttpError('Budget not found', 404);

type Configuration = { id: string, month: Date, amount: Prisma.Decimal, categoryId?: string };

async function write(operation: Promise<Configuration>) {
  try {
    const row = await operation;
    return { ...row, month: row.month.toISOString().slice(0, 7), amount: row.amount.toFixed(2) };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') throw createHttpError('Budget already exists for this month', 409);
      if (error.code === 'P2025') throw missing();
      if (error.code === 'P2003' || error.code === 'P2034') throw createHttpError('Budget conflict. Refresh and try again.', 409);
      if (['P2000', 'P2004', 'P2020'].includes(error.code)) throw createHttpError('Invalid budget values', 400);
    }
    throw error;
  }
}

export function create(userId: string, input: BudgetInput) {
  const data = { userId, month: monthStart(input.month), amount: new Decimal(input.amount) };
  if (!('categoryId' in input)) return write(prisma.monthlyBudget.create({ data, select }));
  const { categoryId } = input;
  return write(prisma.$transaction(async tx => {
    await checkCategory(tx, userId, categoryId, 'EXPENSE');
    return tx.categoryBudget.create({ data: { ...data, categoryId }, select: categoryFields });
  }));
}

export function update(userId: string, kind: BudgetKind, id: string, amount: string) {
  const where = { id, userId };
  const data = { amount: new Decimal(amount) };
  return write(kind === 'monthly' ? prisma.monthlyBudget.update({ where, data, select })
    : prisma.categoryBudget.update({ where, data, select: categoryFields }));
}

export async function remove(userId: string, kind: BudgetKind, id: string) {
  const where = { id, userId };
  const result = kind === 'monthly' ? await prisma.monthlyBudget.deleteMany({ where })
    : await prisma.categoryBudget.deleteMany({ where });
  if (!result.count) throw missing();
}

export function budgetQueries(userId: string, start: Date) {
  return [
    prisma.monthlyBudget.findUnique({
      where: { userId_month: { userId, month: start } }, select,
    }),
    prisma.categoryBudget.findMany({
      where: { userId, month: start }, orderBy: [{ category: { name: 'asc' } }, { id: 'asc' }],
      select: { id: true, amount: true, category: { select: categorySelect } },
    }),
  ] as const;
}

export async function overview(userId: string, month: string) {
  const start = monthStart(month);
  const [overall, categories, groups] = await prisma.$transaction([
    ...budgetQueries(userId, start),
    prisma.transaction.groupBy({
      by: ['categoryId'], _sum: { amount: true },
      where: { userId, type: 'EXPENSE', transactionDate: { gte: start, lt: monthStart(month, 1) } },
    }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

  return buildOverview(month, overall, categories, groups.map(group => ({
    id: group.categoryId, amount: group._sum.amount ?? new Decimal(0),
  })));
}

type Queries = ReturnType<typeof budgetQueries>;
export function buildOverview(month: string, overall: Awaited<Queries[0]>, categories: Awaited<Queries[1]>,
  expenses: { id: string; amount: Prisma.Decimal }[]) {
  const byCategory = new Map<string, Prisma.Decimal>();
  let total = new Decimal(0);
  for (const { id, amount: spent } of expenses) {
    byCategory.set(id, spent);
    total = total.plus(spent);
  }
  const categoryBudgets = categories.map(({ id, category, amount }) => ({
    id, categoryId: category.id, categoryName: category.name, categoryIcon: category.icon,
    categoryColor: category.color, isArchived: category.isArchived,
    ...budgetMetrics(amount, byCategory.get(category.id) ?? new Decimal(0)),
  }));
  const overallBudget = overall ? { id: overall.id, ...budgetMetrics(overall.amount, total) } : null;
  return {
    month, currency: 'INR', totalExpenses: total.toFixed(2),
    categoryBudgetCount: categoryBudgets.length,
    exceededCategoryBudgetCount: categoryBudgets.filter(row => row.status === 'EXCEEDED').length,
    overallBudget, alerts: budgetAlerts(month, overallBudget, categoryBudgets),
    categoryBudgets,
  };
}
