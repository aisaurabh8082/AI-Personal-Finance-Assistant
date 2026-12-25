import { goalOverview } from './goal-notifications';
import { budgetQueries, buildOverview } from './budget.service';
import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';
import { monthWindow } from '../utils/month';
import { financialSummary, percentage, type Totals } from '../utils/financial-summary';

type CategoryInfo = { id: string; name: string; icon: string | null; color: string | null };
type Spending = CategoryInfo & { amount: Prisma.Decimal };
type AccountTotals = Totals & { priorIncome: Prisma.Decimal; priorExpenses: Prisma.Decimal };
type Monthly = Totals & { month: string };

export async function getDashboard(userId: string, month: string) {
  const { months, start, end, historyStart } = monthWindow(month);
  const [accounts, monthly, spending, recent, overall, categories] = await prisma.$transaction([
    // A missing user (stale token) and an existing user with no history are distinct.
    prisma.$queryRaw<AccountTotals[]>`
      SELECT COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'INCOME'), 0) AS income,
             COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'EXPENSE'), 0) AS expenses,
             COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'INCOME'
               AND t.transaction_date < ${start.toISOString().slice(0, 10)}::date), 0) AS "priorIncome",
             COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'EXPENSE'
               AND t.transaction_date < ${start.toISOString().slice(0, 10)}::date), 0) AS "priorExpenses"
      FROM users u LEFT JOIN transactions t ON t.user_id = u.id
      WHERE u.id = ${userId}::uuid
      GROUP BY u.id`,
    prisma.$queryRaw<Monthly[]>`
      SELECT to_char(transaction_date, 'YYYY-MM') AS month,
             COALESCE(SUM(amount) FILTER (WHERE type = 'INCOME'), 0) AS income,
             COALESCE(SUM(amount) FILTER (WHERE type = 'EXPENSE'), 0) AS expenses
      FROM transactions
      WHERE user_id = ${userId}::uuid
        AND transaction_date >= ${historyStart.toISOString().slice(0, 10)}::date
        AND transaction_date < ${end.toISOString().slice(0, 10)}::date
      GROUP BY 1`,
    prisma.$queryRaw<Spending[]>`
      SELECT c.id, c.name, c.icon, c.color, SUM(t.amount) AS amount
      FROM transactions t JOIN categories c ON c.id = t.category_id AND c.user_id = t.user_id
      WHERE t.user_id = ${userId}::uuid AND t.type = 'EXPENSE'
        AND t.transaction_date >= ${start.toISOString().slice(0, 10)}::date
        AND t.transaction_date < ${end.toISOString().slice(0, 10)}::date
      GROUP BY c.id ORDER BY amount DESC, c.id`,
    prisma.transaction.findMany({
      where: { userId, transactionDate: { gte: start, lt: end } },
      orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
      select: {
        id: true, description: true, type: true, transactionDate: true, amount: true,
        category: { select: { id: true, name: true, icon: true, color: true } },
      },
    }),
    ...budgetQueries(userId, start),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

  if (!accounts[0]) throw createHttpError('Authentication required', 401);
  const byMonth = new Map(monthly.map(row => [row.month, row]));
  const selected = byMonth.get(month);

  return {
    month,
    financialGoals: await goalOverview(userId),
    budget: buildOverview(month, overall, categories, spending),
    summary: financialSummary(accounts[0], { income: accounts[0].priorIncome, expenses: accounts[0].priorExpenses }, selected),
    cashFlow: months.map(key => ({
      month: key,
      income: byMonth.get(key)?.income.toFixed(2) ?? '0.00',
      expenses: byMonth.get(key)?.expenses.toFixed(2) ?? '0.00',
    })),
    spendingBreakdown: spending.map(({ amount, ...category }) => ({
      category, amount: amount.toFixed(2), percentage: percentage(amount, selected!.expenses),
    })),
    recentTransactions: recent.map(row => ({
      ...row, amount: row.amount.toFixed(2), transactionDate: row.transactionDate.toISOString().slice(0, 10),
    })),
  };
}
