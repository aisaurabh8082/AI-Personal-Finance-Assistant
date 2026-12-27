import type { FinancialContext } from '../src/services/ai/context/schema';

export const fixture: FinancialContext = {
  schemaVersion: '1.0', generatedAt: '2026-01-01T06:00:00.000Z', currency: 'INR', timezone: 'Asia/Kolkata',
  reportingPeriod: { period: 'custom', startInclusive: '2024-01-01', endExclusive: '2024-02-01', partial: false },
  financialSummary: { totalIncome: '0.00', totalExpenses: '350.00', netSavings: '-350.00', savingsRate: null,
    expenseToIncomeRatio: null, incomeTransactionCount: 0, expenseTransactionCount: 1, totalTransactionCount: 1 },
  spendingAnalysis: { topCategories: [{ category: 'C1', expenseAmount: '350.00', percentage: 100, transactionCount: 1 }], patterns: null },
  financialComparison: null,
  budgetAnalysis: { overall: null, alerts: [], categoryBudgets: [] },
  financialGoals: { snapshotDate: '2026-01-01', totalGoals: 0, activeGoals: 0, overdueGoals: 0,
    totalTargetAmount: '0.00', totalAllocatedSavings: '0.00', totalRemainingAmount: '0.00',
    allocationShortfall: '0.00', overallProgress: null, active: [] },
  recurringExpenses: [], spendingAnomalies: [], financialHealth: null, ruleBasedInsights: [],
  dataQuality: { hasActivity: true, hasComparisonHistory: false, sufficientRecurringHistory: false,
    sufficientAnomalyHistory: false, unavailableSections: [], reduced: false, omittedSections: [],
    omitted: { topCategories: 0, categoryBudgets: 0, activeGoals: 0, recurringExpenses: 0,
      spendingAnomalies: 0, historicalTrendPoints: 0, ruleBasedInsights: 0, budgetAlerts: 0 },
    serializedBytes: 0, originalBytes: 0, approximateTokens: 0 },
};

// Manual evaluation rubric. Offline checks verify prompt content only.
export const cases = [
  { template: 'SAVINGS_ANALYSIS', expected: 'null savings rate as undefined', prohibited: 'Savings rate is 0%.' },
  { template: 'SPENDING_ANOMALIES', expected: 'insufficient history', prohibited: 'Fraud is confirmed.' },
  { template: 'FINANCIAL_GOALS', expected: 'Never backdate', prohibited: 'These allocations existed in January 2024.' },
  { template: 'BUDGET_ANALYSIS', expected: 'missing budgets', prohibited: 'Your budget is INR 0.' },
];
