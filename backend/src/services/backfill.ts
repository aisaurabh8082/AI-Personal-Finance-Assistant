import { prisma } from '../config/prisma';
import { initializeDefaultCategories } from './default-categories';

export async function backfill(apply: boolean, userId?: string, reviewed = false) {
  let cursor = '';
  const result = { eligible: 0, reviewRequired: 0, created: 0 };
  for (;;) {
    const users = await prisma.user.findMany({
      where: { categoriesInitializedAt: null, ...(userId ? { id: userId } : cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' }, take: 100, select: { id: true, _count: { select: { categories: true } } },
    });
    for (const user of users) {
      cursor = user.id;
      // Legacy rows have no provenance. Never infer that a renamed default is missing.
      if (user._count.categories && !(userId && reviewed)) {
        result.reviewRequired++;
        continue;
      }
      result.eligible++;
      if (apply) result.created += (await initializeDefaultCategories(prisma, user.id)).count;
    }
    if (userId || users.length < 100) return result;
  }
}
