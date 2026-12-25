import { summary as goalSummary, goal } from '../types/goal.types'
import { z } from 'zod'
import { overview } from './budget.service'
import { apiRequest } from './api'
import { SessionExpired } from './auth'

const decimal = z.string().regex(/^-?\d+\.\d{2}$/)
const amount = z.string().regex(/^\d+\.\d{2}$/)
const category = z.object({
  id: z.uuid(), name: z.string().min(1), icon: z.string().nullable(), color: z.string().nullable(),
})
const summary = z.object({
  totalBalance: decimal, openingBalance: decimal, closingBalance: decimal, monthlyIncome: amount, monthlyExpenses: amount,
  netSavings: decimal, savingsRate: decimal.nullable(),
})
const flow = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), income: amount, expenses: amount })
const spending = z.object({ category, amount, percentage: amount })
const transaction = z.object({
  id: z.uuid(), description: z.string(), category, type: z.enum(['INCOME', 'EXPENSE']),
  amount, transactionDate: z.iso.date(),
})
const responseSchema = z.object({
  status: z.literal('success'),
  data: z.object({
    month: flow.shape.month, summary, cashFlow: z.array(flow).length(6),
    spendingBreakdown: z.array(spending), recentTransactions: z.array(transaction).max(5),
    budget: overview,
    financialGoals: goalSummary.extend({ preview: goal.pick({ id: true, name: true, priority: true,
      targetDate: true, effectiveStatus: true, targetAmount: true, allocatedSavings: true, progressPercentage: true }).array().max(4) }).optional(),
  }),
})

export type DashboardResponse = z.infer<typeof responseSchema>
export type DashboardData = DashboardResponse['data']
export type FinancialSummary = z.infer<typeof summary>
export type CashFlowItem = z.infer<typeof flow>
export type SpendingCategory = z.infer<typeof spending>
export type RecentTransaction = z.infer<typeof transaction>
export interface ApiErrorResponse {
  status: 'error'
  message: string
  errors?: Record<string, string[]>
}

export async function fetchDashboard(month: string, signal: AbortSignal): Promise<DashboardData> {
  let response: Response
  try {
    response = await apiRequest('/api/dashboard?' + new URLSearchParams({ month }), {
      credentials: 'include', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    })
  } catch {
    throw new Error('Could not reach Finance Assistant. Check your connection and try again.')
  }
  switch (response.status) {
    case 401: throw new SessionExpired('Could not confirm access to your dashboard.')
    case 400: throw new Error('Choose a valid current or previous month.')
    case 403: throw new Error('You do not have access to this dashboard.')
    case 429: throw new Error('Too many requests. Please wait before retrying.')
    case 200: break
    default: throw new Error('The dashboard service is unavailable. Please try again later.')
  }
  const parsed = responseSchema.safeParse(await response.json().catch(() => null))
  const first = new Date(month + '-01T00:00:00Z')
  function expectedMonth(index: number) {
    const date = new Date(first)
    date.setUTCMonth(first.getUTCMonth() + index - 5)
    return date.toISOString().slice(0, 7)
  }
  if (!parsed.success || parsed.data.data.month !== month || parsed.data.data.budget.month !== month ||
      parsed.data.data.cashFlow.some((row, index) => row.month !== expectedMonth(index)) ||
      parsed.data.data.recentTransactions.some(row => !row.transactionDate.startsWith(month))) {
    throw new Error('The dashboard response was incomplete or invalid. Please retry.')
  }
  return parsed.data.data
}
