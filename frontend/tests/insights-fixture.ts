export const user = { id: 'user-test', email: 'demo@example.test', fullName: 'Asha Rao' }
export const available = { enabled: true, configured: true, available: true, reason: null, connectivityVerified: false }
export const options = {
  defaultTemplate: 'COMPREHENSIVE_INSIGHTS', defaultPeriod: 'this_month',
  templates: ['COMPREHENSIVE_INSIGHTS','FINANCIAL_OVERVIEW','SPENDING_ANALYSIS','BUDGET_ANALYSIS',
    'SAVINGS_ANALYSIS','FINANCIAL_GOALS','SPENDING_ANOMALIES'],
  periods: ['this_month','last_month','last_3_months','last_6_months','this_year','last_year','custom'],
  custom: { minDate: '0002-01-01', maxDate: '2026-12-26', maxDays: 366, timezone: 'Asia/Kolkata', inclusive: true },
}
const reportingPeriod = { period: 'this_month', startInclusive: '2026-12-01', endExclusive: '2026-12-27' }
export const generated = {
  status: 'GENERATED', requestId: 'demo-request', source: 'AI', providerRequestMade: true, provider: 'openai',
  model: 'Demo model', generatedAt: '2026-12-26T06:20:00.000Z', durationMs: 2480,
  templateId: options.defaultTemplate, reportingPeriod, goalSnapshotDate: '2026-12-26',
  usage: { inputTokens: 1450, outputTokens: 320, totalTokens: 1770 },
  financialSummary: { totalIncome: '125000.00', totalExpenses: '82500.00', netSavings: '42500.00', savingsRate: 34 },
  summary: 'You set aside part of your income this month. Your spending limit is close, so review upcoming purchases before adding to your goals.',
  dataQuality: { hasActivity: true, unavailableSections: [] },
  dataLimitations: ['This month is still in progress.'],
  disclaimer: 'For financial education only. This is not personalized professional financial advice.',
  insights: [
    { id: 'a', severity: 'WARNING', category: 'BUDGET', title: 'Little room in the budget', priority: 1,
      description: 'Recorded expenses are close to the monthly spending limit.',
      evidence: [{ id: 'budget.utilization', label: 'Budget utilization', unit: 'PERCENT', value: 91.67, scope: { reportingPeriod } }],
      recommendation: 'Check upcoming bills before making flexible purchases.' },
    { id: 'b', severity: 'POSITIVE', category: 'SAVINGS', title: 'A positive savings balance', priority: 2,
      description: 'Your recorded income exceeds expenses for the selected period.',
      evidence: [{ id: 'summary.netSavings', label: 'Net savings', unit: 'INR', value: '42500.00', scope: { reportingPeriod } }],
      recommendation: 'Decide how much to keep available for unexpected expenses.' },
    { id: 'c', severity: 'INFORMATIONAL', category: 'FINANCIAL_GOALS', title: 'Review goal allocations', priority: 3,
      description: 'Your current goal allocations cover part of your total target.',
      evidence: [{ id: 'goals.overallProgress', label: 'Goal progress', unit: 'PERCENT', value: 62, scope: { snapshotDate: '2026-12-26' } }],
      recommendation: 'Compare your next planned contribution with your goal deadline.' },
  ],
}
