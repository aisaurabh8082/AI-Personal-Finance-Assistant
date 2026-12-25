import './guard.cjs';
import { randomUUID } from 'node:crypto';
import { afterAll, expect, test } from 'vitest';
import { prisma } from '../src/config/prisma';
import { Prisma } from '../src/generated/prisma/client';
import { monthStart } from '../src/utils/month';

afterAll(() => prisma.$disconnect());

async function fixture() {
  const { id: userId } = await prisma.user.create({ data: {
    fullName: 'Budget Test', email: randomUUID() + '@example.test', mobile: '9876543210',
    passwordHash: 'unused', termsAcceptedAt: new Date(),
  } });
  const category = await prisma.category.create({ data: { userId, type: 'EXPENSE', name: 'Travel' } });
  const monthly = { userId, month: monthStart('2026-12'), amount: new Prisma.Decimal('999999999999.99') };
  return { monthly, specific: { ...monthly, categoryId: category.id } };
}

test('independent limits preserve dates, decimal precision and per-owner uniqueness', async () => {
  for (const { monthly, specific } of [await fixture(), await fixture()]) {
    const row = await prisma.categoryBudget.create({ data: specific });
    expect(row.categoryType).toBe('EXPENSE');
    expect(row.amount.toFixed(2)).toBe('999999999999.99');
    expect(await prisma.monthlyBudget.count({ where: { userId: monthly.userId } })).toBe(0);
    const overall = await prisma.monthlyBudget.create({ data: { ...monthly, amount: new Prisma.Decimal('0.01') } });
    expect(overall.amount.toFixed(2)).toBe('0.01');
    expect(overall.month.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(row.month).toEqual(overall.month);
    await expect(prisma.monthlyBudget.create({ data: monthly })).rejects.toMatchObject({ code: 'P2002' });
    await expect(prisma.categoryBudget.create({ data: specific })).rejects.toMatchObject({ code: 'P2002' });
    const month = monthStart('2027-01');
    await prisma.monthlyBudget.create({ data: { ...monthly, month } });
    await prisma.categoryBudget.create({ data: { ...specific, month } });
    const other = await prisma.category.create({ data: { userId: monthly.userId, type: 'EXPENSE', name: 'Food' } });
    await prisma.categoryBudget.create({ data: { ...specific, categoryId: other.id } });
  }
});

test('database checks enforce positive limits and first-of-month dates', async () => {
  const { monthly, specific } = await fixture();
  for (const amount of ['0.00', '-0.01']) {
    await expect(prisma.monthlyBudget.create({ data: { ...monthly, amount } })).rejects.toThrow(/monthly_budgets_amount_positive/);
    await expect(prisma.categoryBudget.create({ data: { ...specific, amount } })).rejects.toThrow(/category_budgets_amount_positive/);
  }
  const month = new Date('2026-12-02');
  await expect(prisma.monthlyBudget.create({ data: { ...monthly, month } })).rejects.toThrow(/monthly_budgets_month_first_day/);
  await expect(prisma.categoryBudget.create({ data: { ...specific, month } })).rejects.toThrow(/category_budgets_month_first_day/);
});

test('only existing, owned expense categories can be assigned', async () => {
  const { monthly, specific } = await fixture();
  const other = await fixture();
  const income = await prisma.category.create({ data: { userId: monthly.userId, name: 'Pay', type: 'INCOME' } });
  await expect(prisma.categoryBudget.create({ data: { ...specific, categoryId: income.id, categoryType: 'INCOME' } }))
    .rejects.toThrow(/category_budgets_expense_only/);
  for (const categoryId of [income.id, other.specific.categoryId, randomUUID()]) {
    await expect(prisma.categoryBudget.create({ data: { ...specific, categoryId } })).rejects.toMatchObject({ code: 'P2003' });
  }
  await expect(prisma.monthlyBudget.create({ data: { ...monthly, userId: randomUUID() } })).rejects.toMatchObject({ code: 'P2003' });
});

test('archiving preserves history and deleting either budget leaves the expense intact', async () => {
  const { monthly, specific } = await fixture();
  const { userId, categoryId } = specific;
  const overall = await prisma.monthlyBudget.create({ data: { ...monthly, amount: '1.00' } });
  await expect(prisma.user.delete({ where: { id: userId } })).rejects.toMatchObject({ code: 'P2003' });
  const budget = await prisma.categoryBudget.create({ data: { ...specific, amount: '0.50' } });
  await expect(prisma.category.delete({ where: { id: categoryId } })).rejects.toMatchObject({ code: 'P2003' });
  const expense = await prisma.transaction.create({ data: {
    userId, categoryId, type: 'EXPENSE', amount: '2.00', description: 'Fare', transactionDate: monthly.month,
  } });
  await prisma.category.update({ where: { id: categoryId }, data: { isArchived: true } });
  await prisma.monthlyBudget.delete({ where: { id: overall.id } });
  const history = await prisma.categoryBudget.findUniqueOrThrow({ where: { id: budget.id }, include: { category: true } });
  expect(history.category.isArchived).toBe(true);
  expect(history.category.id).toBe(categoryId);
  await prisma.categoryBudget.delete({ where: { id: budget.id } });
  expect(await prisma.transaction.findUnique({ where: { id: expense.id } })).toEqual(expense);
});
