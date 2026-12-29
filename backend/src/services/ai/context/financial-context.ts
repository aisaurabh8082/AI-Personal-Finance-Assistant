import { z } from 'zod';
import { analyticsQuerySchema } from '../../../validations/analytics.validation';
import { Decimal } from '../../../utils/financial-summary';
import { getCategories, getSummary } from '../../analytics.service';
import { advancedForRange } from '../../advanced-analytics.service';
import { budgetForRange } from '../../budget-goal-analytics.service';
import { budgetAlerts } from '../../budget-alert.service';
import { bounds, categoryLimits, comparison, goalSnapshot, reportingRange } from './sources';
import { ContextError, contextSchema, limitsSchema, sections, summarySchema,
  type ContextOptions, type FinancialContext } from './schema';
import { optimize } from './optimize';

type Unavailable = FinancialContext['dataQuality']['unavailableSections'][number];

function validate(userId: string, input: unknown, options: ContextOptions) {
  try {
    z.uuid().parse(userId);
    const query = analyticsQuerySchema.parse(input);
    return { query, limits: limitsSchema.parse(options), range: reportingRange(query) };
  } catch {
    throw new ContextError('CONTEXT_INVALID_REQUEST');
  }
}

export async function buildFinancialContext(userId: string, input: z.input<typeof analyticsQuerySchema>,
  options: ContextOptions = {}, chatLabel?: (name:string) => string | undefined): Promise<FinancialContext> {
  const { query, range, limits } = validate(userId, input, options);
  const unavailableSections: Unavailable[] = [];
  async function optional<T>(section: Unavailable, load: () => Promise<T>) {
    try { return await load(); }
    catch { unavailableSections.push(section); return null; }
  }
  try {
    const financialSummary = summarySchema.parse(await getSummary(userId, range));
    const goals = await optional('financialGoals', () => goalSnapshot(userId, limits.activeGoals));
    const [categories, compare, budget, categoryRows, advanced] = await Promise.all([
      optional('topCategories', () => getCategories(userId, range, financialSummary.totalExpenses)),
      optional('financialComparison', () => comparison(userId, range, query, financialSummary)),
      optional('budgetAnalysis.overall', async () => {
        const { overall, trends } = await budgetForRange(userId, range, true);
        const alerts = trends.flatMap(row => {
          if (!row.status || !row.budgetAmount || row.remaining === null || row.utilization === null) return [];
          return budgetAlerts(row.month, { id: row.month, amount: row.budgetAmount, spent: row.actualExpenses,
            remaining: row.remaining, utilization: String(row.utilization), status: sections.alerts.element.shape.status.parse(row.status) }, []);
        }).sort((a,b) => a.severity.localeCompare(b.severity) || b.month.localeCompare(a.month));
        return { overall: sections.overall.parse(overall.budgetedMonths ? overall : null), alerts: sections.alerts.parse(alerts) };
      }),
      optional('categoryBudgets', () => categoryLimits(userId, range)),
      optional('advancedAnalytics', () => advancedForRange(userId, range)),
    ]);

    // Allocate aliases only after all parallel reads finish, in deterministic priority order.
    const aliases = new Map<string, string>();
    function alias(id: string) {
      if (!aliases.has(id)) aliases.set(id, 'C' + (aliases.size + 1));
      return aliases.get(id)!;
    }
    const data = advanced?.analytics;
    const topCategories = categories?.map(row => ({
      ...row, ...(chatLabel && { label: chatLabel(row.name) }), category: alias(row.categoryId),
    })) ?? null;
    const categoryBudgets = categoryRows?.map(row => ({ ...row, category: alias(row.categoryId) })) ?? null;
    const recurringExpenses = data?.recurringExpenses.sort((a,b) =>
      b.occurrenceCount - a.occurrenceCount || new Decimal(b.estimatedMonthlyCost).cmp(a.estimatedMonthlyCost)
      || a.patternId.localeCompare(b.patternId)).map(row => ({ ...row, category: alias(row.categoryId) })) ?? null;
    const spendingAnomalies = data?.anomalies.sort((a,b) =>
      new Decimal(b.absoluteDifference).cmp(a.absoluteDifference) || a.transactionId.localeCompare(b.transactionId))
      .map(row => ({ ...row, category: alias(row.categoryId) })) ?? null;

    // Zod objects strip every non-allowlisted source property, including nested free text and IDs.
    const context = contextSchema.parse({
      schemaVersion: '1.0', generatedAt: new Date().toISOString(), currency: 'INR', timezone: 'Asia/Kolkata',
      reportingPeriod: { ...bounds(range), period: query.period, partial: range.partial },
      financialSummary, spendingAnalysis: { topCategories, patterns: data?.spendingPatterns ?? null },
      financialComparison: compare?.data ?? null,
      budgetAnalysis: { overall: budget?.overall ?? null, alerts: budget?.alerts ?? null, categoryBudgets },
      financialGoals: goals, recurringExpenses, spendingAnomalies,
      financialHealth: data ? { savingsConsistency: data.savingsConsistency,
        monthlySpendingTrends: data.monthlySpendingTrends.slice().reverse() } : null,
      ruleBasedInsights: data?.insights ?? null,
      dataQuality: {
        hasActivity: financialSummary.totalTransactionCount > 0, hasComparisonHistory: compare?.hasHistory ?? null,
        sufficientRecurringHistory: advanced?.recurringHistory ?? null,
        sufficientAnomalyHistory: advanced?.anomalyHistory ?? null, unavailableSections: unavailableSections.sort(),
        reduced: false, omitted: { topCategories: 0, categoryBudgets: 0, budgetAlerts: 0,
          activeGoals: goals ? Math.max(0, goals.activeGoals - goals.active.length) : 0,
          recurringExpenses: 0, spendingAnomalies: 0, historicalTrendPoints: 0, ruleBasedInsights: 0 },
        omittedSections: [], originalBytes: 0, serializedBytes: 0, approximateTokens: 0,
      },
    });
    return optimize(context, limits);
  } catch (error) {
    if (error instanceof ContextError) throw error;
    throw new ContextError('CONTEXT_UNAVAILABLE');
  }
}
