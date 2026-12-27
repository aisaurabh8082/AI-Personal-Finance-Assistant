import type { FinancialContext } from '../context/schema';
import type { TemplateId } from '../prompts/types';
import { confirmedRecurring, hasBaseline } from '../structured/evidence';

// Use the same eligibility rules as the registered evidence builder.
export function missingData(template: TemplateId, c: FinancialContext): string | null {
  const q = c.dataQuality;
  const budget = c.budgetAnalysis;
  const hasBudget = Boolean(budget.overall?.budgetedMonths || budget.categoryBudgets?.length);
  const hasGoals = Boolean(c.financialGoals?.totalGoals);
  const activity = q.hasActivity;
  const transactions = 'Record income or expenses in the selected period, or choose a period with transactions.';
  const unavailable = 'Some financial records could not be loaded. Try again later.';
  switch (template) {
    case 'BUDGET_ANALYSIS':
      if (hasBudget) return null;
      return q.unavailableSections.some(s => s === 'budgetAnalysis.overall' || s === 'categoryBudgets')
        ? unavailable : 'Set an overall or category budget for the selected period.';
    case 'FINANCIAL_GOALS':
      if (!c.financialGoals) return unavailable;
      return hasGoals ? null : 'Create a financial goal to review progress and allocations.';
    case 'SPENDING_ANALYSIS':
      return c.financialSummary.expenseTransactionCount ? null : 'Record expenses or select a period with spending.';
    case 'SPENDING_ANOMALIES':
      if (q.unavailableSections.includes('advancedAnalytics')) return unavailable;
      if (q.sufficientRecurringHistory && c.recurringExpenses?.some(confirmedRecurring))
        return null;
      if (q.sufficientAnomalyHistory && c.spendingAnomalies?.some(hasBaseline))
        return null;
      if (!activity) return transactions;
      return !q.sufficientRecurringHistory || !q.sufficientAnomalyHistory
        ? 'Record recurring expenses over multiple months and more observations per category to establish a baseline.'
        : 'No confirmed recurring patterns or spending anomalies are available. Try another reporting period.';
    case 'COMPREHENSIVE_INSIGHTS':
      return activity || hasBudget || hasGoals ? null : transactions;
    case 'FINANCIAL_OVERVIEW':
    case 'SAVINGS_ANALYSIS':
      return activity ? null : transactions;
  }
}
