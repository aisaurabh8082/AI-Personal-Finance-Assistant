import type { Prisma, TransactionType } from '../generated/prisma/client';

const defaults: Record<TransactionType, string[]> = {
  EXPENSE: [
    'Housing', 'Groceries', 'Transport', 'Healthcare', 'Shopping', 'Food & Dining',
    'Entertainment', 'Education', 'Utilities', 'Travel', 'Insurance', 'Others',
  ],
  INCOME: ['Salary', 'Freelancing', 'Business', 'Interest', 'Bonus', 'Other income'],
};

// Accept either the shared client or the caller's transaction client.
export function initializeDefaultCategories(db: Pick<Prisma.TransactionClient, 'category'>, userId: string) {
  const types = Object.keys(defaults) as TransactionType[];
  return db.category.createMany({
    data: types.flatMap(type => defaults[type].map(name => ({ userId, type, name }))),
    skipDuplicates: true,
  });
}
