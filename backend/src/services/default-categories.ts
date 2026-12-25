import type { Prisma, TransactionType } from '../generated/prisma/client';

const defaults: Record<TransactionType, string[]> = {
  EXPENSE: [
    'Housing', 'Groceries', 'Transport', 'Healthcare', 'Shopping', 'Food & Dining',
    'Entertainment', 'Education', 'Utilities', 'Travel', 'Insurance', 'Others',
  ],
  INCOME: ['Salary', 'Freelancing', 'Business', 'Interest', 'Bonus', 'Other income'],
};

type Client = Prisma.TransactionClient;
export async function initializeDefaultCategories(db: Client, userId: string): Promise<{ count: number }> {
  return db.$transaction(tx => seed(tx, userId));
}

async function seed(db: Client, userId: string) {
  // PostgreSQL rechecks the predicate after waiting for a competing update.
  const claimed = await db.user.updateMany({
    where: { id: userId, categoriesInitializedAt: null },
    data: { categoriesInitializedAt: new Date() },
  });
  if (!claimed.count) return { count: 0 };
  const types = Object.keys(defaults) as TransactionType[];
  return db.category.createMany({
    data: types.flatMap(type => defaults[type].map(name => ({ userId, type, name }))),
    skipDuplicates: true,
  });
}
