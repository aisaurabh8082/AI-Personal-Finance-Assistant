import { z } from 'zod'
import { apiRequest } from './api'

const decimal = z.string().regex(/^\d+\.\d{2}$/)
const status = z.enum(['ON_TRACK', 'APPROACHING_LIMIT', 'LIMIT_REACHED', 'EXCEEDED'])
const monthly = z.object({
  id: z.uuid(), amount: decimal, spent: decimal, remaining: z.string().regex(/^-?\d+\.\d{2}$/),
  utilization: decimal, status,
})
const category = monthly.extend({
  categoryId: z.uuid(), categoryName: z.string(), categoryIcon: z.string().nullable(),
  categoryColor: z.string().nullable(), isArchived: z.boolean(),
})
const alert = monthly.extend({
  id: z.string().min(1), budgetId: z.uuid(), budgetType: z.enum(['MONTHLY_BUDGET', 'CATEGORY_BUDGET']),
  categoryId: z.uuid().optional(), categoryName: z.string().optional(), month: z.string(),
  severity: z.enum(['WARNING', 'CRITICAL']), status: status.exclude(['ON_TRACK']),
  title: z.string(), message: z.string(), exceededAmount: decimal.optional(),
}).refine(row => row.status !== 'EXCEEDED' || row.exceededAmount !== undefined)
export type BudgetAlert = z.infer<typeof alert>
export const overview = z.object({
  alerts: alert.array(),
  month: z.string(), currency: z.literal('INR'), totalExpenses: decimal,
  categoryBudgetCount: z.int().nonnegative(), exceededCategoryBudgetCount: z.int().nonnegative(),
  overallBudget: monthly.nullable(), categoryBudgets: category.array(),
}).refine(data => data.alerts.every(row => row.month === data.month))
export type BudgetStatus = z.infer<typeof status>
export type BudgetOverview = z.infer<typeof overview>
export type BudgetSummary = Pick<BudgetOverview, 'totalExpenses' | 'categoryBudgetCount' | 'exceededCategoryBudgetCount' | 'overallBudget'>
export type MonthlyBudget = z.infer<typeof monthly>
export type CategoryBudget = z.infer<typeof category>
export type UpdateBudgetRequest = { amount: string }
export type CreateMonthlyBudgetRequest = UpdateBudgetRequest & { month: string }
export type CreateCategoryBudgetRequest = CreateMonthlyBudgetRequest & { categoryId: string }
export type BudgetResponse<T> = { status: 'success', data: T }

const messages: Record<number, string> = {
  400: 'Check the budget details and category.',
  401: 'Your session has expired.',
  403: 'Access denied. Check your permissions.',
  404: 'This budget is no longer available.',
  409: 'A budget already exists or has changed. Review the month and use Edit Budget.',
  429: 'Too many requests. Please wait and try again.',
}
export class BudgetApiError extends Error {
  status: number
  fields: Record<string, string[]>
  constructor(code: number, fields: Record<string, string[]> = {}) {
    super(messages[code] ?? (code ? 'The server could not complete the request.' : 'Could not connect. Check your connection.'))
    this.status = code
    this.fields = fields
  }
}

async function request<T>(path: string, schema: z.ZodType<T>, method = 'GET', body?: object, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15000)
  try {
    const res = await apiRequest('/api/budgets' + path, {
      method, credentials: 'include', cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    if (!res.ok) {
      const error = res.status === 400 ? await res.json().catch(() => null) : null
      const fields = z.record(z.string(), z.string().array()).safeParse(error?.errors)
      throw new BudgetApiError(res.status, fields.data)
    }
    const text = await res.text()
    if (!text.trim() && method === 'DELETE') return schema.parse(undefined)
    const result = z.object({ status: z.literal('success'), data: schema }).safeParse(JSON.parse(text))
    if (!result.success) throw new BudgetApiError(502)
    return result.data.data as T
  } catch (error) {
    if (error instanceof BudgetApiError) throw error
    throw new BudgetApiError(0)
  }
}

export function getBudgetOverview(month: string, signal?: AbortSignal) {
  return request('?month=' + encodeURIComponent(month), overview.refine(data => data.month === month), 'GET', undefined, signal)
}

const record = z.object({ id: z.uuid(), month: z.string(), amount: decimal })
const monthlyResponse = z.object({ budget: record })
const categoryResponse = z.object({ budget: record.extend({ categoryId: z.uuid() }) })
const deleted = (id: string) => z.object({ id: z.literal(id) }).optional()

export function createMonthlyBudget({ month, amount }: CreateMonthlyBudgetRequest) {
  return request('/monthly', monthlyResponse, 'POST', { month, amount })
}
export function createCategoryBudget({ month, categoryId, amount }: CreateCategoryBudgetRequest) {
  return request('/categories', categoryResponse, 'POST', { month, categoryId, amount })
}
export function updateMonthlyBudget(id: string, { amount }: UpdateBudgetRequest) {
  return request('/monthly/' + encodeURIComponent(id), monthlyResponse, 'PATCH', { amount })
}
export function updateCategoryBudget(id: string, { amount }: UpdateBudgetRequest) {
  return request('/categories/' + encodeURIComponent(id), categoryResponse, 'PATCH', { amount })
}
export function deleteMonthlyBudget(id: string) {
  return request('/monthly/' + encodeURIComponent(id), deleted(id), 'DELETE', {})
}
export function deleteCategoryBudget(id: string) {
  return request('/categories/' + encodeURIComponent(id), deleted(id), 'DELETE', {})
}
