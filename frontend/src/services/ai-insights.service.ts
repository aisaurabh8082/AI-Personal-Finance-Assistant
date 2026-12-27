import { z } from 'zod'
import { apiRequest } from './api'
import { SessionExpired } from './auth'
import type { AnalyticsRequest } from './analytics.service'

export const templates = {
  COMPREHENSIVE_INSIGHTS: 'Comprehensive Financial Insights', FINANCIAL_OVERVIEW: 'Financial Overview',
  SPENDING_ANALYSIS: 'Spending Analysis', BUDGET_ANALYSIS: 'Budget Analysis', SAVINGS_ANALYSIS: 'Savings Analysis',
  FINANCIAL_GOALS: 'Financial Goal Analysis', SPENDING_ANOMALIES: 'Spending Anomaly Analysis',
} as const
const template = z.enum(Object.keys(templates) as (keyof typeof templates)[])
const period = z.enum(['this_month','last_month','last_3_months','last_6_months','this_year','last_year','custom'])
export type Selection = Pick<AnalyticsRequest, 'period' | 'startDate' | 'endDate'> & { template: keyof typeof templates; forceRefresh?:boolean }
const status = z.object({ available: z.boolean(), enabled: z.boolean(), configured: z.boolean(), reason: z.string().nullable() })
const options = z.object({
  templates: z.array(template).nonempty(), periods: z.array(period).nonempty(), defaultTemplate: template, defaultPeriod: period,
  custom: z.object({ minDate: z.iso.date(), maxDate: z.iso.date(), maxDays: z.number().int().positive() }),
}).refine(o => o.templates.includes(o.defaultTemplate) && o.periods.includes(o.defaultPeriod))

const range = z.object({ startInclusive: z.iso.date(), endExclusive: z.iso.date() })
const decimal = z.string().regex(/^-?\d+\.\d{2}$/)
const evidence = z.object({
  id: z.string(), label: z.string(), scope: z.union([z.object({ snapshotDate: z.iso.date() }),
    z.object({ reportingPeriod: range, previousPeriod: range.optional() })]),
}).and(z.discriminatedUnion('unit', [
  z.object({ unit: z.literal('INR'), value: decimal }),
  z.object({ unit: z.enum(['PERCENT', 'PERCENTAGE_POINTS', 'COUNT', 'MULTIPLIER']), value: z.number() }),
]))
const insight = z.object({
  id: z.string(), title: z.string(), description: z.string(), recommendation: z.string(), priority: z.number().int(),
  category: z.enum(['OVERVIEW','INCOME','SPENDING','SAVINGS','BUDGET','FINANCIAL_GOALS','RECURRING_EXPENSES','SPENDING_ANOMALIES','FINANCIAL_HEALTH']),
  severity: z.enum(['POSITIVE','INFORMATIONAL','WARNING','CRITICAL']), evidence: z.array(evidence).nonempty(),
})
const count = z.number().int().nonnegative()
const result = z.object({
  requestId: z.string(), templateId: template, generatedAt: z.iso.datetime(), reportingPeriod: range.extend({ period }),
  goalSnapshotDate: z.iso.date().nullable(), summary: z.string(), dataLimitations: z.array(z.string()), disclaimer: z.string(),
  financialSummary: z.object({ totalIncome: decimal.nullable(), totalExpenses: decimal.nullable(), netSavings: decimal.nullable(), savingsRate: z.number().nullable() }),
  dataQuality: z.object({ hasActivity: z.boolean(), unavailableSections: z.array(z.string()) }),
  cacheHit:z.boolean().optional(),expiresAt:z.iso.datetime().nullish(),remainingGenerations:count.optional(),
  estimatedCostUsd: z.string().nullable().optional(),
  durationMs: count, model: z.string().nullable(), usage: z.object({
    inputTokens: count.optional(), outputTokens: count.optional(), totalTokens: count.optional(),
  }).optional(),
  insights: z.array(insight).max(3),
}).and(z.discriminatedUnion('status', [
  z.object({ status: z.literal('GENERATED'), source: z.literal('AI'), providerRequestMade: z.boolean() }),
  z.object({ status: z.literal('INSUFFICIENT_DATA'), source: z.literal('SYSTEM'), providerRequestMade: z.literal(false) }),
]))
export type InsightsStatus = z.infer<typeof status>
export type InsightsOptions = z.infer<typeof options>
export type InsightsResult = z.infer<typeof result>
export type Insight = z.infer<typeof insight>
export type Evidence = z.infer<typeof evidence>

export class InsightsError extends Error {
  code: string
  retryAt?: number
  constructor(code: string, retryAt?: number) {
    super('Insights request failed')
    this.code = code
    this.retryAt = retryAt
  }
}

export function retryTime(header: string | null) {
  if (!header) return
  const now = Date.now()
  const value = /^\d+$/.test(header) ? now + Number(header) * 1000 : Date.parse(header)
  if (Number.isSafeInteger(value) && value > now) return value
}

async function read<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal, selection?: Selection) {
  let response: Response
  try {
    response = await apiRequest('/api/ai/insights/' + path, {
      credentials: 'include', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(selection ? 120000 : 15000)]),
      ...(selection && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        ...(selection.forceRefresh && {forceRefresh:true}), template: selection.template, period: selection.period,
        ...(selection.period === 'custom' && { startDate: selection.startDate, endDate: selection.endDate }),
      }) }),
    })
  } catch (error) {
    throw new InsightsError(error instanceof Error && error.name === 'TimeoutError' ? 'AI_TIMEOUT' : 'NETWORK')
  }
  if (response.status === 401) throw new SessionExpired()
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const code = z.object({ code: z.string() }).safeParse(body).data?.code
    throw new InsightsError(code ?? (response.status === 429 ? 'LIMIT' : response.status === 403 ? 'FORBIDDEN' : 'SERVER'),
      [429,503].includes(response.status) ? retryTime(response.headers.get('Retry-After')) : undefined)
  }
  const parsed = z.object({ status: z.literal('success'), data: schema }).safeParse(body)
  if (!parsed.success) throw new InsightsError('INVALID')
  return parsed.data.data
}

export const getInsightsStatus = (signal: AbortSignal) => read('status', status, signal)
export const getInsightsOptions = (signal: AbortSignal) => read('options', options, signal)
export async function generateInsights(input: Selection, signal: AbortSignal) {
  const data = await read('generate', result, signal, input)
  const range = data.reportingPeriod
  if ((data.status==='GENERATED' && data.providerRequestMade===Boolean(data.cacheHit)) || data.templateId !== input.template || range.period !== input.period || range.startInclusive >= range.endExclusive ||
    (input.period === 'custom' && (range.startInclusive !== input.startDate ||
      Date.parse(range.endExclusive) - Date.parse(input.endDate!) !== 86400000)) ||
    (data.status === 'INSUFFICIENT_DATA' && data.insights.length)) throw new InsightsError('INVALID')
  return data
}
