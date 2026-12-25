import { z } from 'zod'

export const categories = {
  VEHICLE: 'Vehicle', PROPERTY: 'Property', TRAVEL: 'Travel', EMERGENCY_FUND: 'Emergency Fund',
  EDUCATION: 'Education', RETIREMENT: 'Retirement', WEDDING: 'Wedding', BUSINESS: 'Business', OTHER: 'Other',
} as const
export const priorities = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' } as const
export const statuses = { ACTIVE: 'Active', COMPLETED: 'Completed', OVERDUE: 'Overdue', PAUSED: 'Paused', ARCHIVED: 'Archived' } as const
export type GoalCategory = keyof typeof categories
export type GoalPriority = keyof typeof priorities
export type GoalStatus = keyof typeof statuses
export const category = z.enum(Object.keys(categories) as GoalCategory[])
export const priority = z.enum(Object.keys(priorities) as GoalPriority[])
const decimal = z.string().regex(/^\d+\.\d{2}$/)
const count = z.int().nonnegative()
export const goal = z.object({
  id: z.uuid(), name: z.string(), description: z.string().nullable(), category, priority,
  lifecycleStatus: z.enum(['ACTIVE','PAUSED','ARCHIVED']), effectiveStatus: z.enum(Object.keys(statuses) as GoalStatus[]),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(), archivedAt: z.iso.datetime().nullable(),
  targetDate: z.iso.date(), targetAmount: decimal, allocatedSavings: decimal, remainingAmount: decimal,
  progressPercentage: decimal, monthsRemaining: count, requiredMonthlySavings: decimal.nullable(),
})
export const savings = z.object({
  currency: z.literal('INR'), totalRecordedIncome: decimal, totalRecordedExpenses: decimal,
  totalRecordedSavings: z.string().regex(/^-?\d+\.\d{2}$/), totalAllocatedSavings: decimal,
  unallocatedSavings: decimal, allocationShortfall: decimal,
})
export const summary = savings.extend({
  totalGoals: count, activeGoals: count, completedGoals: count, pausedGoals: count, overdueGoals: count,
  totalTargetAmount: decimal, totalRemainingAmount: decimal, overallProgress: decimal,
})
export const pagination = z.object({
  currentPage: count, pageSize: count, totalPages: count, totalRecords: count,
  hasNextPage: z.boolean(), hasPreviousPage: z.boolean(),
})
export const entry = z.object({
  id: z.uuid(), goalId: z.uuid(), type: z.enum(['CONTRIBUTION','WITHDRAWAL']), contributionDate: z.iso.date(),
  amount: decimal, notes: z.string().nullable(), createdAt: z.iso.datetime(),
})
export type FinancialGoal = z.infer<typeof goal>
export type GoalSummary = z.infer<typeof summary>
export type Savings = z.infer<typeof savings>
export type GoalContribution = z.infer<typeof entry>
export type ContributionType = GoalContribution['type']
export type CreateGoalRequest = Pick<FinancialGoal, 'name' | 'category' | 'targetAmount' | 'targetDate' | 'priority'> & { description?: string | null }
export type UpdateGoalRequest = Partial<CreateGoalRequest>
export type CreateContributionRequest = { amount: string, contributionDate: string, notes?: string }
export type CreateWithdrawalRequest = { amount: string, withdrawalDate: string, notes?: string }
export type Paging = { page: number, limit: number, sortOrder: 'asc' | 'desc' }
export type GoalFilters = Paging & { search: string, category: GoalCategory | '', priority: GoalPriority | '',
  status: GoalStatus | '', includeArchived: boolean, sortBy: 'targetDate' | 'createdAt' | 'progress' }
export type HistoryFilters = Paging & { type: ContributionType | '', startDate: string, endDate: string }
