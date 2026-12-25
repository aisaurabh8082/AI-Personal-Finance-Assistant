import { z } from 'zod';
import { GoalCategory, GoalPriority } from '../generated/prisma/client';
import { create as transaction } from './transaction.validation';
export { id } from './transaction.validation';

export const empty = z.strictObject({});
const text = z.string().trim().max(100).refine(value => !value.includes('\0'));
const fields = z.strictObject({
  name: text.min(1),
  description: z.string().max(500).refine(value => !value.includes('\0')).nullable().optional(),
  category: z.enum(GoalCategory),
  targetAmount: transaction.shape.amount,
  targetDate: z.iso.date().min(10).refine(value => value >= '0001-01-01'),
  priority: z.enum(GoalPriority),
});
export const create = fields.extend({ priority: fields.shape.priority.default('MEDIUM') });
export const update = fields.partial().refine(value => Object.keys(value).length > 0, 'Provide at least one field');
export const list = z.strictObject({
  search: text.optional(),
  status: z.enum(['ACTIVE', 'PAUSED', 'OVERDUE', 'COMPLETED', 'ARCHIVED']).optional(),
  priority: fields.shape.priority.optional(),
  category: fields.shape.category.optional(),
  includeArchived: z.enum(['true', 'false']).default('false').transform(v => v === 'true'),
  sortBy: z.enum(['createdAt', 'targetDate', 'progress']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  page: z.string().regex(/^[1-9]\d{0,4}$/).transform(Number).default(1),
  limit: z.enum(['10', '25', '50']).transform(Number).default(10),
}).refine(q => (q.page - 1) * q.limit <= 100000, 'Maximum offset is 100000');

export type GoalInput = z.infer<typeof create>;
export type GoalPatch = z.infer<typeof update>;
export type GoalQuery = z.infer<typeof list>;

const entry = z.strictObject({ amount: transaction.shape.amount, notes: transaction.shape.notes });
export const contribution = entry.extend({ contributionDate: fields.shape.targetDate.optional() });
export const withdrawal = entry.extend({ withdrawalDate: fields.shape.targetDate.optional() });
export const key = z.string().regex(/^[a-zA-Z0-9._:-]{1,128}$/).optional();
export const history = z.strictObject({
  type: z.enum(['CONTRIBUTION', 'WITHDRAWAL']).optional(),
  startDate: fields.shape.targetDate.optional(),
  endDate: fields.shape.targetDate.optional(),
  page: list.shape.page, limit: list.shape.limit, sortOrder: list.shape.sortOrder,
}).refine(q => !q.startDate || !q.endDate || q.startDate <= q.endDate, 'Invalid date range')
  .refine(q => (q.page - 1) * q.limit <= 100000, 'Maximum offset is 100000');
export type HistoryQuery = z.infer<typeof history>;
