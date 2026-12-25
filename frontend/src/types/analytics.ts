export interface AnalyticsDateRange { start: string; end: string }
export interface AnalyticsPeriod extends AnalyticsDateRange { label: string }
export interface AnalyticsSummary { totalIncome: string; totalExpenses: string; netSavings: string; savingsRate: number | null; averageMonthlyIncome: string; averageMonthlyExpenses: string }
export interface IncomeExpenseData { label: string; income: string; expenses: string }
export interface SavingsTrendData { label: string; netSavings: string; savingsRate: number | null }
export interface CategorySpendingData { categoryId: string; name: string; icon?: string; color: string; amount: string; percentage: number; transactionCount: number }
export interface PeriodComparison { current: string | null; previous: string | null; absoluteChange: string | null; percentageChange: number | null }
export interface BudgetPerformance { budgeted: string; actual: string; remaining: string; utilization: number | null; status: 'ON_TRACK' | 'APPROACHING_LIMIT' | 'LIMIT_REACHED' | 'EXCEEDED' }
export interface GoalAnalytics { totalTarget: string; allocatedSavings: string; remaining: string; progress: number | null; activeGoals: number; completedGoals: number; availableSavings: string; allocationShortfall: string }
export interface FinancialHealthIndicators { savingsRate: number | null; expenseToIncomeRatio: number | null; budgetUtilization: number | null; allocationShortfall: string | null; emergencyFundProgress: number | null }
export interface AnalyticsReportOptions { format: 'pdf' | 'csv'; period: AnalyticsPeriod; sections: string[] }
