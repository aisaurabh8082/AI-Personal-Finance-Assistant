import { z } from 'zod';
import { dashboardQuerySchema } from './dashboard.validation';
import { create as transaction, id } from './transaction.validation';

export { id, dashboardQuerySchema as overview };
export const empty = z.strictObject({});
export const update = z.strictObject({ amount: transaction.shape.amount });
export function monthly() {
  return update.extend({ month: dashboardQuerySchema().shape.month.unwrap() });
}
export function category() {
  return monthly().extend({ categoryId: id });
}
export type BudgetInput = z.infer<ReturnType<typeof monthly>> | z.infer<ReturnType<typeof category>>;
export type BudgetKind = 'monthly' | 'categories';
