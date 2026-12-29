import { Decimal } from '../../../utils/financial-summary';
import { z } from 'zod';

const count = z.number().int().nonnegative();
// Accept exact decimal equivalents only. Never round away fractional paise.
const money = z.union([z.string().regex(/^-?\d+(?:\.\d+)?$/), z.number().finite()])
  .pipe(z.union([z.string(), z.number()]).refine(value => {
    const amount = new Decimal(value);
    return amount.decimalPlaces() <= 2 &&
      (typeof value === 'string' || amount.abs().times(100).lte(Number.MAX_SAFE_INTEGER));
  }).transform(value => new Decimal(value).toFixed(2)));
const percent = z.number().nullable();
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const date = z.iso.date();
const period = z.object({ startInclusive: date, endExclusive: date });
const category = z.string().regex(/^C[1-9]\d*$/);
const label = z.enum(['this_month', 'last_month', 'last_3_months', 'last_6_months', 'this_year', 'last_year', 'custom']);
export const limitsSchema = z.strictObject({
  topCategories: count.default(5), categoryBudgets: count.default(5), activeGoals: count.default(5),
  recurringExpenses: count.default(5), spendingAnomalies: count.default(5),
  historicalTrendPoints: count.default(12), ruleBasedInsights: count.default(5),
  maxBytes: count.positive().default(16000),
});
export type ContextOptions = z.input<typeof limitsSchema>;
export type Limits = z.output<typeof limitsSchema>;

export const summarySchema = z.object({
  totalIncome: money, totalExpenses: money, netSavings: money,
  savingsRate: percent, expenseToIncomeRatio: percent,
  incomeTransactionCount: count, expenseTransactionCount: count, totalTransactionCount: count,
});
const change = z.object({ current: money, previous: money, absoluteChange: money, percentageChange: percent });
const days = z.object({ total: money, days: count, average: money });
const alert = z.enum(['CRITICAL', 'WARNING']).nullable();
const budgetStatus = z.enum(['ON_TRACK', 'APPROACHING_LIMIT', 'LIMIT_REACHED', 'EXCEEDED']);
export const sections = {
  topCategories: z.array(z.object({ category, label: z.string().trim().min(1).max(80).optional().default(''), expenseAmount: money, percentage: percent, transactionCount: count })),
  patterns: z.object({
    averageDailySpending: money, highestIndividualExpense: money.nullable(),
    highestSpendingDay: z.object({ date, amount: money }).nullable(), weekday: days, weekend: days,
  }),
  financialComparison: z.object({
    previousPeriod: period, income: change, expenses: change, netSavings: change,
    savingsRate: z.object({ current: percent, previous: percent, percentagePoints: percent }),
  }),
  overall: z.object({
    totalConfiguredBudget: money, actualExpenses: money, remainingBudget: money,
    utilization: percent, budgetedMonths: count, monthsWithoutBudgets: count,
    monthsExceeded: count, budgetConsistency: percent,
  }).nullable(),
  alerts: z.array(z.object({ month, status: budgetStatus, severity: alert })),
  categoryBudgets: z.array(z.object({
    category, month, amount: money, spent: money, remaining: money,
    utilization: z.number(), status: budgetStatus, alert,
  })),
  goals: z.object({
    snapshotDate: date, totalGoals: count, activeGoals: count, overdueGoals: count,
    totalTargetAmount: money, totalAllocatedSavings: money, totalRemainingAmount: money,
    allocationShortfall: money, overallProgress: percent,
    active: z.array(z.object({
      targetDate: date, targetAmount: money, allocatedSavings: money, remainingAmount: money,
      progressPercentage: z.number(), requiredMonthlySavings: money.nullable(), monthsRemaining: count,
    })),
  }),
  recurringExpenses: z.array(z.object({
    category, occurrenceCount: count, lastPaymentDate: date, estimatedMonthlyCost: money,
    status: z.enum(['CONFIRMED', 'POTENTIAL']), frequency: z.literal('monthly'),
  })),
  spendingAnomalies: z.array(z.object({
    category, date, amount: money, historicalMedian: money, absoluteDifference: money,
    expenseMultiplier: z.number(), baselineObservationCount: count,
  })),
  financialHealth: z.object({
    savingsConsistency: z.object({ monthsWithRecordedActivity: count, positiveSavingsMonths: count, consistencyPercentage: percent }),
    monthlySpendingTrends: z.array(z.object({ month, totalExpenses: money, netSavings: money, transactionCount: count })),
  }),
  ruleBasedInsights: z.array(z.object({
    type: z.literal('SPENDING_CONCENTRATION'), metrics: z.object({ amount: money, percentage: z.number() }),
  })),
};

export const contextSchema = z.object({
  schemaVersion: z.literal('1.0'), generatedAt: z.iso.datetime(), currency: z.literal('INR'),
  timezone: z.literal('Asia/Kolkata'), reportingPeriod: period.extend({ period: label, partial: z.boolean() }),
  financialSummary: summarySchema,
  spendingAnalysis: z.object({ topCategories: sections.topCategories.nullable(), patterns: sections.patterns.nullable() }),
  financialComparison: sections.financialComparison.nullable(),
  budgetAnalysis: z.object({
    overall: sections.overall, alerts: sections.alerts.nullable(), categoryBudgets: sections.categoryBudgets.nullable(),
  }),
  financialGoals: sections.goals.nullable(),
  recurringExpenses: sections.recurringExpenses.nullable(),
  spendingAnomalies: sections.spendingAnomalies.nullable(),
  financialHealth: sections.financialHealth.nullable(),
  ruleBasedInsights: sections.ruleBasedInsights.nullable(),
  dataQuality: z.object({
    hasActivity: z.boolean(), hasComparisonHistory: z.boolean().nullable(),
    sufficientRecurringHistory: z.boolean().nullable(), sufficientAnomalyHistory: z.boolean().nullable(),
    unavailableSections: z.array(z.enum(['topCategories','financialComparison','budgetAnalysis.overall',
      'categoryBudgets','financialGoals','advancedAnalytics'])),
    reduced: z.boolean(), omitted: limitsSchema.omit({ maxBytes: true }).extend({ budgetAlerts: count }),
    omittedSections: z.array(z.enum(['financialHealth', 'spendingPatterns', 'financialComparison'])),
    originalBytes: count, serializedBytes: count, approximateTokens: count,
  }),
});
export interface FinancialContext extends z.infer<typeof contextSchema> {}
export class ContextError extends Error {
  constructor(readonly code: 'CONTEXT_INVALID_REQUEST' | 'CONTEXT_UNAVAILABLE' | 'CONTEXT_TOO_LARGE') {
    super(code);
  }
}
