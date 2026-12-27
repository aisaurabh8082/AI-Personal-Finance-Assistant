import { AIError } from '../errors';
import { templateIdSchema, type Template, type TemplateId } from './types';

const base = ['reportingPeriod', 'dataQuality', 'financialSummary'] as const;
const registry: Record<TemplateId, Template> = {
  FINANCIAL_OVERVIEW: {
    templateId: 'FINANCIAL_OVERVIEW', version: '1.1.0', description: 'Period performance and changes',
    task: 'Summarize income, expenses, net savings and savings rate. Compare with the previous period only when hasComparisonHistory is true.',
    required: base, optional: ['financialComparison'], recommendedMaxOutputTokens: 450,
  },
  SPENDING_ANALYSIS: {
    templateId: 'SPENDING_ANALYSIS', version: '1.1.0', description: 'Expense concentration and trends',
    task: 'Identify top expense categories, spending concentration and supported monthly trends. Suggest reviewing discretionary costs without assuming which anonymous categories are discretionary.',
    required: [...base, 'spendingAnalysis'], optional: ['financialHealth', 'ruleBasedInsights'], recommendedMaxOutputTokens: 550,
  },
  BUDGET_ANALYSIS: {
    templateId: 'BUDGET_ANALYSIS', version: '1.1.0', description: 'Budget limits and headroom',
    task: 'Review overall and category utilization, remaining amounts and approaching or exceeded limits. Suggest practical adjustments. Distinguish missing budgets from unused limits and partial months from full months.',
    required: [...base, 'budgetAnalysis'], optional: ['spendingAnalysis'], recommendedMaxOutputTokens: 550,
    examples: 'Utilization 85% with an approaching alert → review remaining purchases. No configured budget → explain that utilization is unavailable.',
  },
  SAVINGS_ANALYSIS: {
    templateId: 'SAVINGS_ANALYSIS', version: '1.1.0', description: 'Savings and consistency',
    task: 'Explain net savings, savings rate, consistency across active months and historical changes where supported. Suggest one realistic savings opportunity. With zero income, treat a null savings rate as undefined.',
    required: base, optional: ['financialHealth', 'financialComparison'], recommendedMaxOutputTokens: 500,
    examples: 'Income INR 0 and null rate → rate unavailable. Net savings INR -200 → review one flexible cost without promising a specific saving.',
  },
  FINANCIAL_GOALS: {
    templateId: 'FINANCIAL_GOALS', version: '1.1.0', description: 'Current goal funding and deadlines',
    task: 'Refer to the current snapshot. Review active progress, allocated savings, remaining targets, deadlines and allocation shortfalls. Use only existing backend projections or required monthly savings. Never backdate current allocations.',
    required: [...base, 'financialGoals'], optional: ['financialHealth'], recommendedMaxOutputTokens: 600,
  },
  SPENDING_ANOMALIES: {
    templateId: 'SPENDING_ANOMALIES', version: '1.1.0', description: 'Recurring patterns and unusual spending',
    task: 'Describe recurring patterns and unusual expenses using historical medians and observation counts. Explain detection limits and insufficient history. Suggest verifying entries without alleging fraud. A potential recurrence is unconfirmed.',
    required: base, optional: ['spendingAnomalies', 'recurringExpenses'], recommendedMaxOutputTokens: 550,
  },
  COMPREHENSIVE_INSIGHTS: {
    templateId: 'COMPREHENSIVE_INSIGHTS', version: '1.3.0', description: 'Prioritized financial review',
    task: [
      'Summarize overall finances. Prioritize supported observations and useful actions. Use distinct titles. Leave snapshot dates to the backend.',
      'Copy evidenceIds exactly from approvedEvidenceIds. For each ID the chosen category MUST appear in allowedCategories[id]. Never mix incompatible evidence. Use budget.* only for BUDGET. SAVINGS must cite savings or consistency evidence.',
      'Keep figures and identifiers out of all prose. For example, cite summary.netSavings in evidenceIds only and describe the direction in words. Avoid trend language for a single period.',
      'For a deficit cite summary.netSavings with WARNING or CRITICAL. Do not label overspending or zero income POSITIVE. With no income, savings rate is undefined.',
      'Only describe trends or increases and decreases when citing comparison.* or health.*. Keep all prose including limitations free of figures, dates, IDs and category codes. Omit unsupported claims.',
    ].join('\n'),
    required: base, optional: ['financialComparison', 'spendingAnalysis', 'budgetAnalysis', 'financialGoals',
      'financialHealth', 'recurringExpenses', 'spendingAnomalies', 'ruleBasedInsights'], recommendedMaxOutputTokens: 900,
  },
};

export function getTemplate(id: string): Template {
  const parsed = templateIdSchema.safeParse(id);
  if (!parsed.success) throw new AIError('AI_UNSUPPORTED_TEMPLATE');
  return structuredClone(registry[parsed.data]);
}

export function listTemplates() {
  return templateIdSchema.options.map(id => {
    const { task, examples, ...metadata } = getTemplate(id);
    return { ...metadata, supportsFewShot: Boolean(examples) };
  });
}
