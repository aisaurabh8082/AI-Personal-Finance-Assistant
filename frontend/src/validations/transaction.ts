import { z } from 'zod'

const type = z.enum(['INCOME', 'EXPENSE'])
export interface Category {
  id: string
  name: string
  type: z.infer<typeof type>
  color?: string | null
  icon?: string | null
  isArchived?: boolean
}

export function today(date = new Date()) {
  return date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' })
}

export const financialAmount = z.string().min(1, 'Enter an amount.')
  .regex(/^0*\d{1,12}(?:\.\d{1,2})?$/, 'Use up to 12 whole digits and two decimal places.')
  .refine(value => /[1-9]/.test(value), 'Amount must be greater than zero.')

export function transactionSchema(categories: Category[], assignedId?: string) {
  return z.object({
    type,
    amount: financialAmount,
    description: z.string().trim().min(1, 'Enter a description.').max(150, 'Use at most 150 characters.'),
    categoryId: z.string().min(1, 'Choose a category.'),
    transactionDate: z.iso.date('Choose a valid date.').refine(value => value >= '0001-01-01' && value <= today(), 'Choose a valid date through today.'),
    notes: z.string().max(500, 'Use at most 500 characters.').optional(),
  }).refine(data => categories.some(c => (!c.isArchived || c.id === assignedId) && c.id === data.categoryId && c.type === data.type),
    { path: ['categoryId'], message: 'Choose a category for this transaction type.' })
}

export type TransactionInput = z.infer<ReturnType<typeof transactionSchema>>
export type { Transaction } from '../services/transaction.service'
