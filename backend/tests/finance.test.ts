import './guard.cjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { prisma } from '../src/config/prisma';
import { TransactionType } from '../src/generated/prisma/client';
import { initializeDefaultCategories } from '../src/services/default-categories';

after(() => prisma.$disconnect());

async function account() {
  return prisma.user.create({ data: {
    fullName: 'Finance Test', email: randomUUID() + '@example.test', mobile: '9876543210',
    passwordHash: 'unused', termsAcceptedAt: new Date(),
  } });
}

async function expense() {
  const { id: userId } = await account();
  const type = TransactionType.EXPENSE;
  const category = await prisma.category.create({ data: { userId, type, name: 'Home Office' } });
  return { userId, type, categoryId: category.id, description: 'Desk',
    transactionDate: new Date('2026-02-28T13:45:00Z'), amount: '123456789012.34' };
}

test('category names ignore case and whitespace within each user and type', async () => {
  const { userId, type } = await expense();
  const data = { userId, type, name: ' HOME\t  office ' };
  await assert.rejects(prisma.category.create({ data }), { code: 'P2002' });
  await assert.rejects(prisma.category.create({ data: { ...data, name: '  ' } }), /categories_name_nonblank/);
  await prisma.category.create({ data: { ...data, type: 'INCOME' } });
  await prisma.category.create({ data: { ...data, userId: (await account()).id } });
  await assert.rejects(prisma.category.create({ data: { ...data, userId: randomUUID() } }), { code: 'P2003' });
});

test('both directions store exact decimal magnitudes and calendar dates', async () => {
  const data = await expense();
  const { userId } = data;
  const income = await prisma.category.create({ data: { userId, type: 'INCOME', name: 'Work' } });
  await prisma.transaction.create({ data });
  await prisma.transaction.create({ data: { ...data, categoryId: income.id, type: 'INCOME', amount: '0.01' } });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId },
    include: { categories: true, transactions: { orderBy: { amount: 'asc' } } } });
  assert.equal(user.categories.length, 2);
  assert.deepEqual(user.transactions.map(t => [t.type, t.amount.toFixed(2)]),
    [['INCOME', '0.01'], ['EXPENSE', data.amount]]);
  assert.equal(user.transactions[1].transactionDate.toISOString(), '2026-02-28T00:00:00.000Z');
});

test('the database rejects zero and negative amounts', async () => {
  const row = await expense();
  for (const amount of ['0', '-0.01']) {
    await assert.rejects(prisma.transaction.create({ data: { ...row, amount } }), /transactions_amount_positive/);
  }
});

test('PostgreSQL rounds half cents before checking the stored magnitude', async () => {
  const data = await expense();
  const saved = await prisma.transaction.create({ data: { ...data, amount: '1.005' } });
  assert.equal(saved.amount.toFixed(2), '1.01');
  await assert.rejects(prisma.transaction.create({ data: { ...data, amount: '0.004' } }), /transactions_amount_positive/);
});

test('a category must match both the owner and the direction', async () => {
  const row = await expense();
  for (const data of [{ ...row, userId: (await account()).id }, { ...row, type: TransactionType.INCOME }]) {
    await assert.rejects(prisma.transaction.create({ data }), { code: 'P2003' });
  }
});

test('archiving preserves history and deletion is restricted', async () => {
  const data = await expense();
  const where = { id: data.categoryId };
  await prisma.transaction.create({ data });
  await prisma.category.update({ where, data: { isArchived: true } });
  await assert.rejects(prisma.category.delete({ where }), { code: 'P2003' });
  await assert.rejects(prisma.user.delete({ where: { id: data.userId } }), { code: 'P2003' });
});

test('defaults are opt-in, per-user and preserve archived equivalents', async () => {
  const { id: userId } = await account();
  const other = await account();
  assert.equal(await prisma.category.count({ where: { userId } }), 0);
  await prisma.category.create({ data: { userId, name: ' salary ', type: 'INCOME', isArchived: true } });
  assert.equal((await initializeDefaultCategories(prisma, userId)).count, 17);
  assert.equal((await initializeDefaultCategories(prisma, userId)).count, 0);
  assert.equal((await initializeDefaultCategories(prisma, other.id)).count, 18);
  const rows = await prisma.category.findMany({ where: { userId } });
  assert.equal(rows.length, 18);
  assert.equal(rows.filter(row => row.type === 'EXPENSE').length, 12);
  assert.ok(rows.some(row => row.name === ' salary ' && row.isArchived));
});
