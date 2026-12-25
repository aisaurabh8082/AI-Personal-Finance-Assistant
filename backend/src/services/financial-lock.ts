import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';

// Lock user first, then read goals and balances in subsequent READ COMMITTED statements.
// Callbacks must contain only retryable database work.
export async function withFinancialLock<T>(userId: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        const users = await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE` as unknown[];
        if (!users.length) throw createHttpError('Authentication required', 401);
        return work(tx);
      }, { isolationLevel: 'ReadCommitted' });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034') throw error;
      if (attempt >= 2) throw createHttpError('Concurrent financial update. Please retry.', 409);
    }
  }
}
