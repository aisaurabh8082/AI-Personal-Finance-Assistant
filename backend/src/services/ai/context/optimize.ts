import { ContextError, type FinancialContext, type Limits } from './schema';

function measure(context: FinancialContext) {
  const quality = context.dataQuality;
  // Size fields contribute their own digits to the compact UTF-8 serialization.
  for (;;) {
    const bytes = Buffer.byteLength(JSON.stringify(context));
    if (quality.serializedBytes === bytes) return bytes;
    quality.serializedBytes = bytes;
    quality.approximateTokens = Math.ceil(bytes / 4);
  }
}

export function optimize(context: FinancialContext, limits: Limits,
  measureInput?: (context: FinancialContext) => number) {
  const q = context.dataQuality;
  const lists = {
    ruleBasedInsights: context.ruleBasedInsights,
    historicalTrendPoints: context.financialHealth?.monthlySpendingTrends,
    budgetAlerts: context.budgetAnalysis.alerts,
    recurringExpenses: context.recurringExpenses,
    spendingAnomalies: context.spendingAnomalies,
    categoryBudgets: context.budgetAnalysis.categoryBudgets,
    activeGoals: context.financialGoals?.active,
    topCategories: context.spendingAnalysis.topCategories,
  };
  const keys = Object.keys(lists) as (keyof typeof lists)[];
  const original = (key: keyof typeof lists) => (lists[key]?.length ?? 0) + q.omitted[key];
  // Active goal details are already limited by the database query.
  if (!measureInput) {
    q.originalBytes = measure(context);
    while (q.originalBytes !== measure(context)) q.originalBytes = q.serializedBytes;
  }
  for (const key of keys) {
    const list = lists[key];
    if (!list) continue;
    const cap = key === 'budgetAlerts' ? limits.historicalTrendPoints : limits[key];
    const total = original(key);
    list.length = Math.min(list.length, cap);
    q.omitted[key] = total - list.length;
  }
  function fits() {
    q.reduced = q.omittedSections.length > 0 || Object.values(q.omitted).some(n => n > 0);
    return (measureInput ?? measure)(context) <= limits.maxBytes;
  }
  for (const key of keys) {
    const list = lists[key];
    if (!list || fits()) continue;
    const total = original(key);
    const items = list.slice();
    // Find the longest high-priority prefix that fits, without cutting JSON.
    let low = 0, high = list.length;
    function retain(n: number) {
      const target = lists[key] as unknown[];
      target.length = n;
      for (let index = 0; index < n; index++) target[index] = items[index];
      q.omitted[key] = total - n;
    }
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      retain(mid);
      if (fits()) low = mid;
      else high = mid - 1;
    }
    retain(low);
  }
  if (!fits() && context.financialHealth) {
    context.financialHealth = null;
    q.omittedSections.push('financialHealth');
  }
  if (!fits() && context.spendingAnalysis.patterns) {
    context.spendingAnalysis.patterns = null;
    q.omittedSections.push('spendingPatterns');
  }
  if (!fits() && context.financialComparison) {
    context.financialComparison = null;
    q.omittedSections.push('financialComparison');
  }
  if (!fits()) throw new ContextError('CONTEXT_TOO_LARGE');
  return context;
}
