import { Decimal } from '../../../utils/financial-summary';
import type { FinancialContext } from '../context/schema';
import type { Section } from '../prompts/types';
import type { Category } from './registry';
import { AIError } from '../errors';
import { currentDate } from '../../../utils/month';

type Unit = 'INR' | 'PERCENT' | 'PERCENTAGE_POINTS' | 'COUNT' | 'MULTIPLIER';
type Period = Pick<FinancialContext['reportingPeriod'], 'startInclusive' | 'endExclusive'>;
export interface Evidence {
  id: string;
  metric: string;
  label: string;
  value: string | number;
  unit: Unit;
  scope: { reportingPeriod: Period; previousPeriod?: Period } | { snapshotDate: string };
  categories: Category[];
}

export function confirmedRecurring(row: NonNullable<FinancialContext['recurringExpenses']>[number]) {
  return row.status === 'CONFIRMED' && row.occurrenceCount >= 3;
}

export function hasBaseline(row: NonNullable<FinancialContext['spendingAnomalies']>[number]) {
  return row.baselineObservationCount >= 5;
}

// Displayed rates use two decimal places, half up. Accept raw rates only
// when they round to the identical display value (half a hundredth boundary).
function rate(value: string, base: string, displayed: number | null) {
  if (new Decimal(base).isZero()) {
    if (displayed !== null) throw new AIError('AI_INVALID_CONTEXT');
    return null;
  }
  const expected = new Decimal(value).times(100).div(base).toDecimalPlaces(2);
  if (displayed === null || !expected.eq(new Decimal(displayed).toDecimalPlaces(2)))
    throw new AIError('AI_INVALID_CONTEXT');
  return expected.toNumber();
}

function balance(total: string, used: string, remaining: string) {
  if (!new Decimal(total).minus(used).eq(remaining)) throw new AIError('AI_INVALID_CONTEXT');
}

// Only called with the Zod-parsed, optimized context. IDs are local paths, never database keys.
export function buildEvidence(c: FinancialContext, keys: ReadonlySet<Section>) {
  const evidence = new Map<string, Evidence>();
  const { startInclusive, endExclusive } = c.reportingPeriod;
  const reportingPeriod = { startInclusive, endExclusive };
  function add(id: string, label: string, value: string | number | null, unit: Unit,
    categories: Category[], scope: Evidence['scope'] = { reportingPeriod }) {
    if (value !== null) evidence.set(id, { id, metric: id.split('.').at(-1)!, label, value, unit, scope, categories });
  }
  const s = c.financialSummary;
  balance(s.totalIncome, s.totalExpenses, s.netSavings);
  const savingsRate = rate(s.netSavings, s.totalIncome, s.savingsRate);
  const expenseRatio = rate(s.totalExpenses, s.totalIncome, s.expenseToIncomeRatio);
  const income: Category[] = ['INCOME', 'OVERVIEW', 'SAVINGS'];
  const spending: Category[] = ['SPENDING', 'OVERVIEW', 'SAVINGS'];
  const savings: Category[] = ['SAVINGS', 'OVERVIEW', 'FINANCIAL_HEALTH'];
  add('summary.totalIncome', 'Total income', s.totalIncome, 'INR', income);
  add('summary.totalExpenses', 'Total expenses', s.totalExpenses, 'INR', spending);
  add('summary.netSavings', 'Net savings', s.netSavings, 'INR', savings);
  if (s.totalIncome !== '0.00') {
    add('summary.savingsRate', 'Savings rate', savingsRate, 'PERCENT', savings);
    add('summary.expenseToIncomeRatio', 'Expense to income', expenseRatio, 'PERCENT', spending);
  }
  add('summary.totalTransactionCount', 'Recorded transactions', s.totalTransactionCount, 'COUNT', ['OVERVIEW']);
  if (keys.has('spendingAnalysis')) c.spendingAnalysis.topCategories?.forEach(row => {
    add('spending.' + row.category + '.expenseAmount', row.category + ' spending', row.expenseAmount, 'INR', ['SPENDING']);
    add('spending.' + row.category + '.percentage', row.category + ' share', row.percentage, 'PERCENT', ['SPENDING']);
  });
  const b = c.budgetAnalysis;
  if (keys.has('budgetAnalysis')) {
    if (b.overall?.budgetedMonths) {
      const {totalConfiguredBudget, actualExpenses, remainingBudget, utilization} = b.overall;
      balance(totalConfiguredBudget, actualExpenses, remainingBudget);
      add('budget.utilization', 'Budget utilization', rate(actualExpenses, totalConfiguredBudget, utilization), 'PERCENT', ['BUDGET']);
      add('budget.remainingBudget', 'Remaining budget', b.overall.remainingBudget, 'INR', ['BUDGET']);
    }
    b.categoryBudgets?.forEach(row => {
      if (row.month < startInclusive.slice(0,7) || row.month + '-01' >= endExclusive)
        throw new AIError('AI_INVALID_CONTEXT');
      balance(row.amount, row.spent, row.remaining);
      if (new Decimal(row.remaining).lt(0) !== (row.status === 'EXCEEDED')) throw new AIError('AI_INVALID_CONTEXT');
      const key = 'budget.' + row.category + '.' + row.month;
      add(key + '.utilization', row.category + ' utilization ' + row.month, rate(row.spent, row.amount, row.utilization), 'PERCENT', ['BUDGET']);
      add(key + '.remaining', row.category + ' remaining ' + row.month, row.remaining, 'INR', ['BUDGET']);
    });
  }
  const goals = c.financialGoals;
  if (keys.has('financialGoals') && goals) {
    if (goals.snapshotDate !== currentDate(new Date(c.generatedAt))) throw new AIError('AI_INVALID_CONTEXT');
    const scope = { snapshotDate: goals.snapshotDate };
    if (goals.totalGoals) {
      add('goals.totalAllocatedSavings', 'Allocated savings', goals.totalAllocatedSavings, 'INR', ['FINANCIAL_GOALS'], scope);
      add('goals.overallProgress', 'Goal progress', goals.overallProgress, 'PERCENT', ['FINANCIAL_GOALS'], scope);
      add('goals.allocationShortfall', 'Allocation shortfall', goals.allocationShortfall, 'INR', ['FINANCIAL_GOALS'], scope);
      add('goals.totalRemainingAmount', 'Remaining target', goals.totalRemainingAmount, 'INR', ['FINANCIAL_GOALS'], scope);
      goals.active.forEach((goal,i) => {
        add('goals.' + i + '.progressPercentage', 'Active goal ' + (i+1) + ' progress', goal.progressPercentage, 'PERCENT', ['FINANCIAL_GOALS'], scope);
        add('goals.' + i + '.requiredMonthlySavings', 'Active goal ' + (i+1) + ' monthly requirement', goal.requiredMonthlySavings, 'INR', ['FINANCIAL_GOALS'], scope);
      });
    }
  }
  if (keys.has('recurringExpenses') && c.dataQuality.sufficientRecurringHistory)
    c.recurringExpenses?.forEach((r,i) => {
      if (r.lastPaymentDate >= endExclusive) throw new AIError('AI_INVALID_CONTEXT');
      if (confirmedRecurring(r))
        add('recurring.' + i + '.estimatedMonthlyCost', r.category + ' recurring monthly estimate', r.estimatedMonthlyCost,
          'INR', ['RECURRING_EXPENSES'], { snapshotDate: r.lastPaymentDate });
    });
  if (keys.has('spendingAnomalies') && c.dataQuality.sufficientAnomalyHistory)
    c.spendingAnomalies?.forEach((r,i) => {
      if (r.date < startInclusive || r.date >= endExclusive) throw new AIError('AI_INVALID_CONTEXT');
      if (hasBaseline(r))
        add('anomalies.' + i + '.expenseMultiplier', r.category + ' multiple of historical median',
          r.expenseMultiplier, 'MULTIPLIER', ['SPENDING_ANOMALIES']);
    });
  const compare = c.financialComparison;
  if (keys.has('financialComparison') && compare && c.dataQuality.hasComparisonHistory) {
    const { previousPeriod } = compare;
    if (previousPeriod.startInclusive >= previousPeriod.endExclusive || previousPeriod.endExclusive > startInclusive ||
        !new Decimal(compare.income.current).eq(s.totalIncome) || !new Decimal(compare.expenses.current).eq(s.totalExpenses) ||
        !new Decimal(compare.netSavings.current).eq(s.netSavings) ||
        rate(s.netSavings, s.totalIncome, compare.savingsRate.current) !== savingsRate)
      throw new AIError('AI_INVALID_CONTEXT');
    for (const change of [compare.income, compare.expenses, compare.netSavings])
      balance(change.current, change.previous, change.absoluteChange);
    const scope = { reportingPeriod, previousPeriod };
    add('comparison.income.absoluteChange', 'Income change', compare.income.absoluteChange, 'INR', income, scope);
    add('comparison.expenses.absoluteChange', 'Expense change', compare.expenses.absoluteChange, 'INR', spending, scope);
    add('comparison.netSavings.absoluteChange', 'Net savings change', compare.netSavings.absoluteChange, 'INR', savings, scope);
    add('comparison.savingsRate.percentagePoints', 'Savings rate change', compare.savingsRate.percentagePoints,
      'PERCENTAGE_POINTS', savings, scope);
  }
  const health = c.financialHealth?.savingsConsistency;
  if (keys.has('financialHealth') && health && health.monthsWithRecordedActivity >= 2)
    add('health.consistencyPercentage', 'Savings consistency', health.consistencyPercentage, 'PERCENT', savings);
  return evidence;
}
