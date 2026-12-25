import { z } from 'zod'
import { apiRequest } from './api'
import { SessionExpired } from './auth'

const decimal = z.string().regex(/^-?\d+\.\d{2}$/)
const period = z.object({ start: z.string(), end: z.string(), label: z.string(), partial: z.boolean(), months: z.number() })
const summary = z.object({ totalIncome: decimal, totalExpenses: decimal, netSavings: decimal, savingsRate: z.number().nullable(), expenseToIncomeRatio: z.number().nullable(), averageMonthlyIncome: decimal, averageMonthlyExpenses: decimal, incomeTransactionCount: z.number(), expenseTransactionCount: z.number(), totalTransactionCount: z.number(), averageBasisMonths: z.number() })
const flow = z.object({ periodKey: z.string(), income: decimal, expenses: decimal, netSavings: decimal, transactionCount: z.number() })
const category = z.object({ categoryId: z.string(), name: z.string(), icon: z.string().nullable(), color: z.string().nullable(), archived: z.boolean(), expenseAmount: decimal, percentage: z.number().nullable(), transactionCount: z.number() })
const response = z.object({ status: z.literal('success'), data: z.object({ currency: z.literal('INR'), period, comparisonPeriod: z.unknown().nullable(), summary, cashFlow: z.array(flow), savings: z.array(flow.extend({ cumulativeNetSavings: decimal, savingsRate: z.number().nullable() })), categories: z.array(category), comparison: z.unknown().nullable() }) })
export type AnalyticsResponse = z.infer<typeof response>['data']
export type AnalyticsRequest = { period: 'this_month'|'last_month'|'last_3_months'|'last_6_months'|'this_year'|'last_year'|'custom'; startDate?: string; endDate?: string; groupBy?: 'day'|'month' }
export async function getAnalytics(input: AnalyticsRequest, signal: AbortSignal): Promise<AnalyticsResponse> {
  let res: Response
  try { res = await apiRequest('/api/analytics?' + new URLSearchParams(Object.entries(input).filter(([, value]) => value !== undefined) as [string, string][]).toString(), { credentials: 'include', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) }) } catch { throw new Error('Could not reach Finance Assistant. Check your connection and try again.') }
  if (res.status === 401) throw new SessionExpired('Your session has expired.')
  if (res.status === 403) throw new Error('You do not have access to analytics.')
  if (res.status === 400) throw new Error('Choose a valid analytics period and date range.')
  if (!res.ok) throw new Error('The analytics service is unavailable. Please try again later.')
  const parsed = response.safeParse(await res.json().catch(() => null)); if (!parsed.success) throw new Error('The analytics response was incomplete or invalid. Please retry.')
  return parsed.data.data
}
export const getAnalyticsSummary = getAnalytics
export const getCashFlow = getAnalytics
export const getSavingsAnalytics = getAnalytics
export const getCategoryAnalytics = getAnalytics
export const getPeriodComparison = getAnalytics
