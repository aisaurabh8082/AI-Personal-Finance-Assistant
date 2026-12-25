import { z } from 'zod';
import { Prisma } from '../generated/prisma/client';
import { currentDate, currentMonth } from '../utils/month';
import { create as category } from './category.validation';

export const id = z.uuid().toLowerCase();
export const create = z.strictObject({
  type: category.shape.type,
  amount: z.string().regex(/^0*\d{1,12}(?:\.\d{1,2})?$/, 'Expected up to 12 whole digits and two decimal places')
    .refine(value => /[1-9]/.test(value), 'Amount must be positive'),
  description: z.string().trim().min(1).max(150).refine(s => !s.includes('\0')),
  categoryId: id,
  transactionDate: z.iso.date().refine(value => value >= '0001-01-01' && value <= currentDate(), 'Invalid or future date'),
  notes: z.string().max(500).refine(s => !s.includes('\0')).optional(),
});
export const update = create.partial().extend({ notes: create.shape.notes.nullable() })
  .refine(input => Object.keys(input).length > 0, 'At least one field is required');
export type CreateTransaction = z.infer<typeof create>;
export type UpdateTransaction = z.infer<typeof update>;

const dates = {
  month: z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/).refine(m => m <= currentMonth()).optional(),
  startDate: create.shape.transactionDate.optional(),
  endDate: create.shape.transactionDate.optional(),
};
export type Period = { month: string } | { startDate: string, endDate: string };

function scope({ month, startDate, endDate }: z.infer<typeof dateFields>, ctx: z.RefinementCtx): Period {
  if (!startDate && !endDate) return { month: month ?? currentMonth() };
  if (month || !startDate || !endDate || startDate > endDate) {
    ctx.addIssue({ code: 'custom', message: 'Use a month or an ordered pair of dates.' });
    return z.NEVER;
  }
  return { startDate, endDate };
}

const dateFields = z.strictObject(dates);
export const summaryQuery = dateFields.transform(scope);
const boundary = z.string().regex(/^0*\d{1,12}(?:\.\d{1,2})?$/).transform(s => new Prisma.Decimal(s));
export const listQuery = dateFields.extend({
  search: z.string().trim().max(150).refine(s => !s.includes('\0')).optional(),
  type: category.shape.type.optional(),
  categoryId: id.optional(),
  minAmount: boundary.optional(),
  maxAmount: boundary.optional(),
  sortBy: z.enum(['transactionDate', 'amount']).default('transactionDate'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  page: z.string().regex(/^[1-9]\d{0,4}$/).transform(Number).default(1),
  limit: z.enum(['10', '25', '50']).transform(Number).default(10),
}).refine(q => (q.page - 1) * q.limit <= 100000, 'Maximum offset is 100000')
  .refine(q => !q.minAmount || !q.maxAmount || q.minAmount.lte(q.maxAmount), 'Invalid amount range')
  .transform((q, ctx) => ({ ...q, scope: scope(q, ctx) }));
export type ListQuery = z.infer<typeof listQuery>;
