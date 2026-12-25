import './guard.cjs';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../src/generated/prisma/client';

// Deliberately tie both timestamps for December expenses to exercise the ID tie-breaker.
export async function dashboardFixture(db: PrismaClient, userId: string) {
  const other = await db.user.create({ data: {
    fullName: 'Second Account', email: randomUUID() + '@example.test', mobile: '9876543210',
    passwordHash: 'unused', termsAcceptedAt: new Date(),
  } });
  const labels = ['Salary', 'Housing', 'Groceries', 'Transport', 'Shopping'];
  const existing = await db.category.findMany({ where: { userId } });
  const categories = labels.map(name => ({
    id: existing.find(row => row.name === name)?.id ?? randomUUID(), userId, name, type: name === 'Salary' ? 'INCOME' as const : 'EXPENSE' as const,
    isArchived: name === 'Transport',
  }));
  const privateCategory = { ...categories[0]!, id: randomUUID(), userId: other.id };
  await db.category.createMany({ data: [...categories, privateCategory], skipDuplicates: true });
  await db.category.updateMany({ where: { userId, name: 'Transport' }, data: { isArchived: true } });
  function row(category: typeof privateCategory, day: string, amount: string) {
    return {
      id: randomUUID(), userId: category.userId, categoryId: category.id, type: category.type,
      transactionDate: new Date(day), createdAt: new Date(day), amount, description: category.name,
    };
  }
  const november = ['110000', '15000', '10000'].map((amount, i) =>
    row(categories[i]!, '2026-11-30', amount));
  const december = ['120000', '15000', '10000', '5000', '5000'].map((amount, i) =>
    row(categories[i]!, i ? '2026-12-31' : '2026-12-01', amount));
  await db.transaction.createMany({ data: [
    ...november, ...december, row(privateCategory, '2026-12-31', '999999999999.99'),
  ] });
  return { otherId: other.id, december };
}
