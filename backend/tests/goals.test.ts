import './guard.cjs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { prisma } from '../src/config/prisma';

const ids: string[] = [];
const day = new Date('2024-02-29T00:00:00Z');
const max = '999999999999.99';
const goal = () => ({
  userId: ids[0], category: 'EMERGENCY_FUND' as const, name: 'Reserve',
  targetAmount: max, targetDate: day,
});
const entry = (goalId: string) => ({
  userId: ids[0], goalId, type: 'CONTRIBUTION' as const, amount: max, contributionDate: day,
});

beforeAll(async () => {
  const [server] = await prisma.$queryRaw<{ db: string, role: string }[]>
    `SELECT current_database() AS db, current_user AS role`;
  expect(server).toEqual({ db: 'ai_finance_assistant_test', role: 'auth_test' });
  for (let i = 0; i < 2; i++) {
    const user = await prisma.user.create({ data: {
      fullName: 'Goals Test', email: randomUUID() + '@example.test', mobile: '9876543210',
      passwordHash: 'unused', termsAcceptedAt: new Date(),
    } });
    ids.push(user.id);
  }
});

afterAll(async () => {
  try {
    if (!ids.length) return;
    const where = { userId: { in: ids } };
    await prisma.$transaction([
      prisma.goalContribution.deleteMany({ where }), prisma.financialGoal.deleteMany({ where }),
      prisma.transaction.deleteMany({ where }), prisma.categoryBudget.deleteMany({ where }),
      prisma.monthlyBudget.deleteMany({ where }), prisma.category.deleteMany({ where }),
      prisma.user.deleteMany({ where: { id: { in: ids } } }),
    ]);
  } finally {
    await prisma.$disconnect();
  }
});

test('duplicate names, defaults, date-only precision and independent allocation history', async () => {
  const userId = ids[0];
  const where = { userId };
  const category = await prisma.category.create({ data: { userId, type: 'EXPENSE', name: 'Fare' } });
  const categoryId = category.id;
  const budget = { userId, month: new Date('2024-02-01Z'), amount: '8.25' };
  await prisma.monthlyBudget.create({ data: budget });
  await prisma.categoryBudget.create({ data: { ...budget, categoryId } });
  await prisma.transaction.create({ data: {
    userId, categoryId, type: 'EXPENSE', amount: '1.01', description: 'Bus', transactionDate: day,
  } });
  const snapshot = () => Promise.all([
    prisma.transaction.findMany({ where }), prisma.monthlyBudget.findMany({ where }),
    prisma.categoryBudget.findMany({ where }),
  ]);
  const before = await snapshot();
  const first = await prisma.financialGoal.create({ data: goal() });
  expect(first).toMatchObject({ priority: 'MEDIUM', lifecycleStatus: 'ACTIVE', description: null,
    archivedAt: null, targetDate: day });
  expect(first.targetAmount.toFixed(2)).toBe(max);
  const second = await prisma.financialGoal.create({ data: { ...goal(), lifecycleStatus: 'ARCHIVED', archivedAt: new Date() } });
  expect(second.id).not.toBe(first.id);
  const data = entry(first.id);
  const deposit = await prisma.goalContribution.create({ data });
  expect(deposit).toMatchObject({ notes: null, contributionDate: day });
  expect(deposit.amount.toFixed(2)).toBe(max);
  const release = await prisma.goalContribution.create({ data: { ...data, type: 'WITHDRAWAL', amount: '0.01' } });
  expect(release.amount.toFixed(2)).toBe('0.01');
  expect(await prisma.goalContribution.count({ where: { goalId: first.id } })).toBe(2);
  await expect(prisma.financialGoal.delete({ where: { id: first.id } })).rejects.toMatchObject({ code: 'P2003' });
  expect(await snapshot()).toEqual(before);
});

test.each(['0', '-0.01'])('rejects nonpositive target and allocation %s', async amount => {
  await expect(prisma.financialGoal.create({ data: { ...goal(), targetAmount: amount } }))
    .rejects.toThrow(/financial_goals_target_positive/);
  const { id } = await prisma.financialGoal.create({ data: goal() });
  for (const type of ['CONTRIBUTION', 'WITHDRAWAL'] as const) {
    await expect(prisma.goalContribution.create({ data: { ...entry(id), type, amount } }))
      .rejects.toThrow(/goal_contributions_amount_positive/);
  }
});

test.each(['', '  \t\n'])('rejects blank names %j', async name => {
  await expect(prisma.financialGoal.create({ data: { ...goal(), name } }))
    .rejects.toThrow(/financial_goals_name_nonblank/);
});

test('archive timestamp required exactly for archived goals', async () => {
  for (const lifecycleStatus of ['ARCHIVED', 'ACTIVE', 'PAUSED'] as const) {
    const archivedAt = lifecycleStatus === 'ARCHIVED' ? null : new Date();
    await expect(prisma.financialGoal.create({ data: { ...goal(), lifecycleStatus, archivedAt } }))
      .rejects.toThrow(/financial_goals_archive_consistent/);
  }
});

test('PostgreSQL rejects derived lifecycle values', async () => {
  for (const value of ['COMPLETED', 'OVERDUE']) {
    await expect(prisma.$queryRaw`SELECT ${value}::"GoalLifecycleStatus"::text`)
      .rejects.toMatchObject({ code: 'P2010' });
  }
});

test('missing users, missing goals and foreign ownership fail at the database', async () => {
  const userId = randomUUID();
  await expect(prisma.financialGoal.create({ data: { ...goal(), userId } })).rejects.toMatchObject({ code: 'P2003' });
  const { id } = await prisma.financialGoal.create({ data: goal() });
  for (const data of [entry(randomUUID()), { ...entry(id), userId }, { ...entry(id), userId: ids[1] }]) {
    await expect(prisma.goalContribution.create({ data })).rejects.toMatchObject({ code: 'P2003' });
  }
});
