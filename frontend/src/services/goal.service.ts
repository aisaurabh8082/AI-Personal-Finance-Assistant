import { z } from 'zod'
import { apiRequest } from './api'
import { goal, summary, savings, entry, pagination, type GoalFilters, type HistoryFilters,
  type CreateGoalRequest, type UpdateGoalRequest, type CreateContributionRequest, type CreateWithdrawalRequest } from '../types/goal.types'

export class GoalError extends Error {
  status: number
  fields: Record<string, string[]>
  code?: string
  constructor(status: number, message: string, fields: Record<string, string[]> = {}) {
    super(message)
    this.status = status
    this.fields = fields
    this.code = fields.code?.[0]
  }
}

async function request<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal, method = 'GET', body?: object, key?: string) {
  try {
    const timeout = AbortSignal.timeout(15000)
    const response = await apiRequest('/api/goals' + path, {
      method, credentials: 'include', cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ...(body && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(key && { 'Idempotency-Key': key }) } }),
    })
    const json = await response.json().catch(() => null)
    if (!response.ok) {
      const fields = z.record(z.string(), z.string().array()).safeParse(json?.errors).data
      const message = response.status === 403 ? 'Access denied. Check your permissions.'
        : response.status === 401 ? 'Your session has expired.'
        : [400,404,409].includes(response.status) && typeof json?.message === 'string' ? json.message : 'The server could not complete the request.'
      throw new GoalError(response.status, message, fields)
    }
    const result = z.object({ status: z.literal('success'), data: schema }).safeParse(json)
    if (!result.success) throw new GoalError(502, 'Could not verify the server response.')
    return result.data.data as T
  } catch (error) {
    if (error instanceof GoalError) throw error
    throw new GoalError(0, 'Connection interrupted. Check your connection.')
  }
}

function query(filters: GoalFilters | HistoryFilters) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value !== '') params.set(key, String(value))
  return '?' + params
}
const path = (id: string) => '/' + encodeURIComponent(id)
const single = z.object({ goal })
export const getGoals = (filters: GoalFilters, signal?: AbortSignal) =>
  request(query(filters), z.object({ goals: goal.array(), pagination }), signal)
export const getGoalSummary = (signal?: AbortSignal) => request('/summary', summary, signal)
export const getAvailableSavings = (signal?: AbortSignal) => request('/available-savings', savings, signal)
export const getGoalDetails = (id: string, signal?: AbortSignal) =>
  request(path(id), single.refine(r => r.goal.id === id), signal).then(r => r.goal)
export const getContributionHistory = (id: string, filters: HistoryFilters, signal?: AbortSignal) =>
  request(path(id) + '/contributions' + query(filters), z.object({ contributions: entry.array(), pagination })
    .refine(r => r.contributions.every(e => e.goalId === id)), signal)
export const createGoal = (data: CreateGoalRequest) => request('', single, undefined, 'POST', data)
export const updateGoal = (id: string, data: UpdateGoalRequest) => request(path(id), single, undefined, 'PATCH', data)
export const pauseGoal = (id: string) => request(path(id) + '/pause', single, undefined, 'PATCH', {})
export const resumeGoal = (id: string) => request(path(id) + '/resume', single, undefined, 'PATCH', {})
export const archiveGoal = (id: string) => request(path(id), single, undefined, 'DELETE', {})
export const addContribution = (id: string, data: CreateContributionRequest, key: string) =>
  request(path(id) + '/contributions', single.extend({ contribution: entry, availableSavings: savings }), undefined, 'POST', data, key)
export const withdrawContribution = (id: string, data: CreateWithdrawalRequest, key: string) =>
  request(path(id) + '/withdrawals', single.extend({ withdrawal: entry, availableSavings: savings }), undefined, 'POST', data, key)

const notice = z.object({
  id: z.string().min(1), title: z.string(), message: z.string(),
  kind: z.enum(['DEADLINE', 'SHORTFALL', 'MILESTONE']),
  severity: z.enum(['CRITICAL', 'WARNING', 'INFO', 'ACHIEVEMENT']),
  goalId: z.uuid().optional(), achievedAt: z.iso.datetime().optional(),
  milestonePercentage: z.number().optional(), allocationShortfall: savings.shape.allocationShortfall.optional(),
  remainingAmount: goal.shape.remainingAmount.optional(),
})
const notices = z.object({ alerts: notice.array(), achievements: notice.array().max(20) })
export type GoalNotice = z.infer<typeof notice>
export type GoalNotices = z.infer<typeof notices>
export const getGoalNotifications = (signal: AbortSignal) => request('/notifications', notices, signal)
export const goalLink = (row: GoalNotice) => row.goalId ? '/goals?goal=' + row.goalId : '/goals'
