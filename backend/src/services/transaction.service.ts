import { prisma } from '../config/prisma';
import { Prisma, type TransactionType } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';
import { periodSummary } from '../utils/financial-summary';
import { monthStart } from '../utils/month';
import type { CreateTransaction, UpdateTransaction, ListQuery, Period } from '../validations/transaction.validation';
import { categorySelect } from './category.service';

const select = {
  id: true, categoryId: true, amount: true, description: true, type: true, notes: true,
  transactionDate: true, createdAt: true, updatedAt: true, category: { select: categorySelect },
} as const;
type Row = Prisma.TransactionGetPayload<{ select: typeof select }>;
export type TransactionResponse = ReturnType<typeof serialize>;

function serialize(row: Row) {
  return {
    ...row, amount: row.amount.toFixed(2), transactionDate: row.transactionDate.toISOString().slice(0, 10),
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

const missing = () => createHttpError('Transaction not found', 404);
const dateOnly = (day: string) => new Date(day + 'T00:00:00Z');
function period(userId: string, scope: Period): Prisma.TransactionWhereInput {
  if ('month' in scope) {
    return { userId, transactionDate: { gte: monthStart(scope.month), lt: monthStart(scope.month, 1) } };
  }
  const end = dateOnly(scope.endDate);
  end.setUTCDate(end.getUTCDate() + 1);
  return { userId, transactionDate: { gte: dateOnly(scope.startDate), lt: end } };
}

export async function details(userId: string, id: string) {
  const row = await prisma.transaction.findFirst({ where: { id, userId }, select });
  if (!row) throw missing();
  return serialize(row);
}

function filters(userId: string, q: ListQuery): Prisma.TransactionWhereInput {
  const where = period(userId, q.scope);
  if (q.type) where.type = q.type;
  if (q.categoryId) where.categoryId = q.categoryId;
  if (q.search) {
    // PostgreSQL ILIKE treats backslash, percent and underscore specially.
    const literal = q.search.replace(/[\\%_]/g, c => '\\' + c);
    where.description = { contains: literal, mode: 'insensitive' };
  }
  if (q.minAmount || q.maxAmount) where.amount = {
    ...(q.minAmount && { gte: q.minAmount }), ...(q.maxAmount && { lte: q.maxAmount }),
  };
  return where;
}

export async function list(userId: string, q: ListQuery) {
  const where = filters(userId, q);
  const { page, limit, sortOrder } = q;
  return prisma.$transaction(async tx => {
    if (q.categoryId) {
      const category = await tx.category.findFirst({ where: { id: q.categoryId, userId }, select: { type: true } });
      if (!category || (q.type && category.type !== q.type)) throw createHttpError('Invalid category filter', 400);
    }
    const totalRecords = await tx.transaction.count({ where });
    const rows = await tx.transaction.findMany({
      where, select, skip: (page - 1) * limit, take: limit,
      orderBy: [q.sortBy === 'amount' ? { amount: sortOrder } : { transactionDate: sortOrder },
        { createdAt: 'desc' }, { id: 'desc' }],
    });
    const totalPages = Math.ceil(totalRecords / limit);
    return { ...q.scope, transactions: rows.map(serialize), pagination: {
      currentPage: page, pageSize: limit, totalRecords, totalPages,
      hasNextPage: page < totalPages, hasPreviousPage: page > 1 && totalRecords > 0,
    } };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function summary(userId: string, scope: Period) {
  // Both directions and counts come from one PostgreSQL statement snapshot.
  const groups = await prisma.transaction.groupBy({
    by: ['type'], where: period(userId, scope), _sum: { amount: true }, _count: { _all: true },
  });
  const totals = { income: new Prisma.Decimal(0), expenses: new Prisma.Decimal(0) };
  let transactionCount = 0;
  for (const group of groups) {
    totals[group.type === 'INCOME' ? 'income' : 'expenses'] = group._sum.amount ?? new Prisma.Decimal(0);
    transactionCount += group._count._all;
  }
  const { monthlyIncome, monthlyExpenses, netSavings } = periodSummary(totals);
  return { ...scope, currency: 'INR', totalIncome: monthlyIncome, totalExpenses: monthlyExpenses, netCashFlow: netSavings, transactionCount };
}

async function mutate<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>) {
  try {
    return await prisma.$transaction(operation);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') throw missing();
      if (['P2003', 'P2034', 'P2028'].includes(error.code)) {
        throw createHttpError('Transaction conflict. Refresh and try again.', 409);
      }
    }
    throw error;
  }
}

async function checkCategory(tx: Prisma.TransactionClient, userId: string, categoryId: string,
  type: TransactionType, previous?: string) {
  // FOR SHARE allows concurrent assignments but blocks archive/update until commit.
  const [category] = await tx.$queryRaw<{ archived: boolean }[]>`
    SELECT is_archived AS archived FROM categories
    WHERE user_id = ${userId}::uuid AND id = ${categoryId}::uuid AND type = ${type}::"TransactionType"
    FOR SHARE`;
  if (!category || (category.archived && previous !== categoryId)) {
    throw createHttpError('Invalid category', 400, { categoryId: ['Choose an active category of the correct type'] });
  }
}

export function create(userId: string, input: CreateTransaction) {
  return mutate(async tx => {
    const { type, categoryId, amount, description, notes, transactionDate } = input;
    await checkCategory(tx, userId, categoryId, type);
    return serialize(await tx.transaction.create({ select, data: {
      userId, type, categoryId, amount: new Prisma.Decimal(amount), description,
      notes: notes || null, transactionDate: dateOnly(transactionDate),
    } }));
  });
}

export function update(userId: string, id: string, input: UpdateTransaction) {
  return mutate(async tx => {
    // Serialize competing edits before deriving the effective category and type.
    const [current] = await tx.$queryRaw<{ type: TransactionType, categoryId: string }[]>`
      SELECT type, category_id AS "categoryId" FROM transactions
      WHERE user_id = ${userId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    if (!current) throw missing();
    const categoryId = input.categoryId ?? current.categoryId;
    const type = input.type ?? current.type;
    await checkCategory(tx, userId, categoryId, type, current.categoryId);
    return serialize(await tx.transaction.update({ where: { id, userId }, select, data: {
      type, categoryId,
      ...(input.description !== undefined && { description: input.description }),
      ...(input.amount !== undefined && { amount: new Prisma.Decimal(input.amount) }),
      ...(input.transactionDate !== undefined && { transactionDate: dateOnly(input.transactionDate) }),
      ...(input.notes !== undefined && { notes: input.notes || null }),
    } }));
  });
}

export async function remove(userId: string, id: string) {
  const result = await prisma.transaction.deleteMany({ where: { id, userId } });
  if (!result.count) throw missing();
}
