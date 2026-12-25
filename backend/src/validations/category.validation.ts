import { z } from 'zod';

const type = z.enum(['INCOME', 'EXPENSE']);
export const query = z.strictObject({ type: type.optional(), includeArchived: z.enum(['true', 'false']).optional() });
export const create = z.strictObject({
  type,
  name: z.string().transform(s => s.trim().replace(/\s+/gu, ' '))
    .pipe(z.string().min(2).max(50).regex(/^[^\p{Cc}]+$/u)),
  icon: z.enum(['tag', 'home', 'shopping-cart', 'wallet', 'car']).optional(),
  color: z.string().regex(/^#(?:[\da-f]{3}|[\da-f]{6})$/i).optional(),
});
export const update = create.omit({ type: true }).partial().refine(data => Object.keys(data).length > 0);
export type CategoryQuery = z.infer<typeof query>;
export type CreateCategory = z.infer<typeof create>;
export type UpdateCategory = z.infer<typeof update>;
