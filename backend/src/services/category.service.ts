import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';
import type { CategoryQuery, CreateCategory, UpdateCategory } from '../validations/category.validation';

export const categorySelect = { id: true, name: true, type: true, icon: true, color: true, isArchived: true } as const;
export type CategoryResponse = Prisma.CategoryGetPayload<{ select: typeof categorySelect }>;

export async function listCategories(userId: string, { type, includeArchived }: CategoryQuery) {
  const rows = await prisma.category.findMany({
    where: { userId, ...(type && { type }), ...(includeArchived !== 'true' && { isArchived: false }) },
    select: categorySelect, orderBy: { id: 'asc' },
  });
  const order = new Intl.Collator('en-IN', { sensitivity: 'base' });
  return rows.sort((a, b) => order.compare(a.name, b.name));
}

async function write(operation: Promise<CategoryResponse>) {
  try {
    return await operation;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') throw createHttpError('Category name already exists for this type', 409);
      if (error.code === 'P2025') throw createHttpError('Category not found', 404);
      if (error.code === 'P2003') throw createHttpError('Authentication required', 401);
    }
    throw error;
  }
}

export function createCategory(userId: string, input: CreateCategory) {
  const { name, type, icon, color } = input;
  return write(prisma.category.create({ data: { userId, name, type, icon: icon ?? null, color: color ?? null }, select: categorySelect }));
}

export function updateCategory(userId: string, id: string, input: UpdateCategory) {
  const { name, icon, color } = input;
  return write(prisma.category.update({ where: { id, userId }, select: categorySelect,
    data: { ...(name && { name }), ...(icon && { icon }), ...(color && { color }) },
  }));
}

export async function archiveCategory(userId: string, id: string, isArchived: boolean) {
  const where = { id, userId };
  return prisma.$transaction(async tx => {
    await tx.category.updateMany({ where: { ...where, isArchived: !isArchived }, data: { isArchived } });
    const row = await tx.category.findFirst({ where, select: categorySelect });
    if (!row) throw createHttpError('Category not found', 404);
    return row;
  });
}

export async function checkCategory(tx: Prisma.TransactionClient, userId: string, categoryId: string,
  type: CategoryResponse['type'], previous?: string) {
  // FOR SHARE allows concurrent assignments but blocks archive/update until commit.
  const [category] = await tx.$queryRaw<{ archived: boolean }[]>`
    SELECT is_archived AS archived FROM categories
    WHERE user_id = ${userId}::uuid AND id = ${categoryId}::uuid AND type = ${type}::"TransactionType"
    FOR SHARE`;
  if (!category || (category.archived && previous !== categoryId)) {
    throw createHttpError('Invalid category', 400, { categoryId: ['Choose an active category of the correct type'] });
  }
}
