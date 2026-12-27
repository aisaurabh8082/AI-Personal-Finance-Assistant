import { z } from 'zod';
import { currentDate } from '../utils/month';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD').refine(value => { const d = new Date(value + 'T00:00:00Z'); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value; }, 'Invalid calendar date');
export const analyticsQuerySchema = z.strictObject({
  period: z.enum(['this_month', 'last_month', 'last_3_months', 'last_6_months', 'this_year', 'last_year', 'custom']).default('this_month'),
  startDate: date.optional(), endDate: date.optional(), groupBy: z.enum(['day', 'month']).optional(),
}).superRefine((value, ctx) => {
  const custom = value.period === 'custom';
  if (custom && (!value.startDate || !value.endDate)) ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Custom periods require startDate and endDate' });
  if (!custom && (value.startDate || value.endDate)) ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Custom dates are only supported with period=custom' });
  if (value.startDate && value.endDate && value.startDate > value.endDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'End date must not precede start date' });
  const now = currentDate();
  for (const key of ['startDate', 'endDate'] as const) if (value[key] && value[key]! > now) ctx.addIssue({ code: 'custom', path: [key], message: 'Future dates are unavailable' });
  if (value.groupBy === 'day' && value.period !== 'custom' && !['this_month', 'last_month'].includes(value.period)) ctx.addIssue({ code: 'custom', path: ['groupBy'], message: 'Daily grouping is limited to a single calendar month' });
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
