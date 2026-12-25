import { z } from 'zod'
import { financialAmount, type Category } from './transaction'

import type { MonthlyBudget } from '../services/budget.service'

export type Budget = MonthlyBudget & { month: string, category: Category | null }

export function budgetName(budget: Budget) {
  const c = budget.category
  return c ? c.name + (c.isArchived ? ' (archived)' : '') : 'Overall monthly budget'
}

export function budgetSchema(current: string, categories: Category[]) {
  return z.object({
    type: z.enum(['overall', 'category']),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a valid month.')
      .refine(m => m >= '0001-01' && m <= current, 'Choose the current month or an earlier month.'),
    amount: financialAmount,
    categoryId: z.string(),
  }).refine(data => data.type === 'overall' ? !data.categoryId : categories.some(c => c.id === data.categoryId),
    { path: ['categoryId'], message: 'Choose an expense category.' })
}
