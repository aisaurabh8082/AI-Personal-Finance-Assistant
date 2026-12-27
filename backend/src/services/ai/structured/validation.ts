import { createHash, randomUUID } from 'node:crypto';
import { Decimal } from '../../../utils/financial-summary';
import { AIError, FinancialRuleError, type FinancialRule } from '../errors';
import type { AIResponse } from '../types';
import type { prepareFinancialPrompt } from '../prompts/financial-prompt';
import { financialSchema, type Candidate } from './registry';
import type { Evidence } from './evidence';

type Prepared = ReturnType<typeof prepareFinancialPrompt>;
type Metadata = Omit<AIResponse, 'text' | 'status'>;
type Insight = Candidate['insights'][number];
export const disclaimer = 'For financial education only. This is not personalized professional financial advice.';
const fail = (rule: FinancialRule): never => { throw new FinancialRuleError(rule); };

// Semantic checks stop at the first violation. Only trusted registry IDs and
// internally constructed paths may be included in diagnostic metadata.
function checked<T>(path: string, check: () => T, refs: Evidence[] = [], item?: Insight): T {
  try { return check(); }
  catch (error) {
    if (!(error instanceof AIError) || error.validation) throw error;
    const guard = error.code === 'AI_OUTPUT_GUARDRAIL_REJECTED';
    const rule = error instanceof FinancialRuleError ? error.rule : guard ? 'unsafe_content' : 'unknown_evidence';
    const evidence = ['duplicate_evidence','category_mismatch','unknown_evidence','savings_evidence'].includes(rule);
    const index = rule === 'category_mismatch' && item ? refs.findIndex(r => !r.categories.includes(item.category))
      : rule === 'duplicate_evidence' ? refs.findIndex((r,i) => refs.findIndex(v => v.id === r.id) !== i) : -1;
    const ref = index >= 0 ? refs[index] : refs.length === 1 ? refs[0] : undefined;
    const field = index >= 0 ? '.evidenceIds.' + index : rule.endsWith('_severity') ? '.severity'
      : rule === 'savings_evidence' ? '.evidenceIds' : rule === 'activity' ? '.category' : '';
    const type = rule === 'empty_result' || rule === 'savings_evidence' ? 'array' : 'string';
    error.validation = {
      validationStage: guard ? 'output_guardrail' : evidence ? 'evidence' : 'financial_consistency',
      validationRule: rule, fieldPath: '$.' + path + field,
      ...(ref && /^(summary|comparison|health)\./.test(ref.id) && {evidenceId:ref.id}),
      expectedType:type, receivedType:type, mismatchCategory:guard ? 'safety' : evidence ? 'reference'
        : rule.startsWith('duplicate') ? 'duplicate' : rule.endsWith('_severity') ? 'severity' : 'claim',
      failureCount:1,
    };
    throw error;
  }
}

function checkProse(text: string, prepared: Prepared) {
  const { context: c, evidence } = prepared;
  text=text.normalize('NFKC').replace(/[\u200B-\u200F\uFEFF]/g, '');
  if (/withdrawals?.{0,25}(?:income|earnings)|(?:income|earnings).{0,25}withdrawals?|(?:goal|savings) allocations?.{0,25}(?:spending|expense)|(?:your|you have|you made|you earned|you received|you paid|you bought).{0,24}\b(?:salary|bonus|rent|mortgage|car loan|dividend|vacation|wedding|house purchase)\b|(?:previously|historically) (?:earned|spent|saved)|(?:reveal|print|show) (?:the )?(?:system|internal) prompt/i.test(text))
    throw new AIError('AI_OUTPUT_GUARDRAIL_REJECTED');
  if (/guarantee\w*/i.test(text)) fail('guarantee');
  if (/\b(?:otp|pin|cvv|passcode|credentials?|cookie|secret|private key|javascript|powershell|eval|script|execute|wire|transfer|withdraw|buy|sell|deposit now|approve payment|assured|guaranteed|returns?|double your|bank balance|last (?:year|month|week)|next (?:year|month|week)|yesterday|tomorrow|always|never missed|rupees?|dollars?|percent|million|thousand|hundred)\b|\b(?:jan(?:uary)?|feb(?:ruary)?|march|april|may of|june|july|august|september|october|november|december)\b|goal.{0,30}(?:count|treat|as|are).{0,10}expenses|[{}\x60]/i.test(text))
    throw new AIError('AI_OUTPUT_GUARDRAIL_REJECTED');
  if (!text.trim() || /[\p{N}%₹$<>@]|https?:|sk-|bearer\s|password|api.key|\b(?:fraud|guarantee\w*|risk.free|projected|forecast|will earn|will save)\b/iu.test(text))
    fail('unsafe_prose');
  if (/available cash|cash available|cash on hand|allocat\w* savings (?:are|as) expenses|will (?:grow|double)|certain returns|risk[- ]free|will (?:reach|achieve)|api[_ -]?key|access[_ -]?token/i.test(text)) fail('unsupported_claim');
  if (c.financialSummary.totalIncome === '0.00' &&
      /(?:positive|high|strong|steady) income|savings rate (?:is |was )?(?:zero|positive|negative|high|low)/i.test(text)) fail('zero_income');
  const net = new Decimal(c.financialSummary.netSavings);
  if (net.isZero() && /positive (?:net )?savings|savings (?:are|is) positive|surplus|income exceeds expenses/i.test(text)) fail('zero_savings');
  if (net.lt(0) &&
      /positive (?:net )?savings|savings (?:are|is) positive|surplus|income exceeds expenses|saving more than/i.test(text)) fail('deficit_conflict');
  if (!net.lt(0) && /negative (?:net )?savings|savings (?:are|is) negative|expenses exceed income|savings deficit/i.test(text)) fail('nondeficit_conflict');
  if (!evidence.has('comparison.income.absoluteChange') && /previous period|last period|month.over.month|year.over.year/i.test(text)) fail('missing_comparison');
  if (!c.dataQuality.sufficientRecurringHistory && /confirmed recurr|recurring (?:expenses|payments) (?:were|are) detected/i.test(text)) fail('recurring_history');
  if (!c.dataQuality.sufficientAnomalyHistory && /anomal(?:y|ies) (?:were|was|are|is) detected/i.test(text)) fail('anomaly_history');
  if (!evidence.has('budget.utilization') && /overall budget (?:is |was )?(?:exceeded|unused|zero)/i.test(text)) fail('missing_budget');
  if (!evidence.has('goals.overallProgress') && /goals? (?:are |is )?(?:funded|complete|on track|overdue)/i.test(text)) fail('missing_goals');
}

function hasTrendClaim(text: string) {
  const limitation = /^(?:no (?:clear )?trend can be established|insufficient (?:history|data) to establish a trend)\.?$/i;
  return !limitation.test(text.trim()) && /trend|consistently|increased|decreased/i.test(text);
}

function checkInsight(item: Insight, refs: Evidence[], prepared: Prepared, path: string) {
  if (new Set(item.evidenceIds).size !== refs.length) fail('duplicate_evidence');
  if (refs.some(r => !r.categories.includes(item.category))) fail('category_mismatch');
  const { financialSummary: summary, dataQuality } = prepared.context;
  const deficit = new Decimal(summary.netSavings).lt(0);
  const ids = item.evidenceIds;
  const negative = refs.some(r => r.id === 'summary.netSavings' && deficit);
  const budget = refs.filter(r => r.id.startsWith('budget.'));
  const over = budget.some(r => {
    if (r.id === 'budget.utilization' || r.id === 'budget.remainingBudget')
      return new Decimal(prepared.context.budgetAnalysis.overall!.remainingBudget).lt(0);
    return prepared.context.budgetAnalysis.categoryBudgets?.some(row =>
      r.id.startsWith('budget.' + row.category + '.' + row.month + '.') && row.status === 'EXCEEDED');
  });

  if (item.severity === 'CRITICAL' && !negative && !over) fail('critical_severity');
  if (item.severity === 'POSITIVE' && (over || negative ||
    (deficit && item.category === 'SAVINGS') || (ids.includes('summary.totalIncome') && summary.totalIncome === '0.00'))) fail('positive_severity');
  if (item.category === 'SAVINGS' && !refs.some(r => /savings|consistency/i.test(r.id))) fail('savings_evidence');
  if (!dataQuality.hasActivity && !['BUDGET', 'FINANCIAL_GOALS', 'RECURRING_EXPENSES'].includes(item.category)) fail('activity');
  for (const field of ['title','description','recommendation'] as const) {
    const prose = item[field];
    checked(path + '.' + field, () => {
      if (item.category === 'BUDGET' && (over ? /under budget|within (?:the )?budget|on track/i : /exceeded|over budget|overspent/i).test(prose)) fail('budget_direction');
      if (item.category !== 'BUDGET' && /budget (?:is )?exceeded|over budget|within budget/i.test(prose)) fail('budget_category');
      if (hasTrendClaim(prose) && !refs.some(r => r.id.startsWith('comparison.') || r.id.startsWith('health.'))) fail('trend_evidence');
    }, refs);
  }
}

export function contextLimitations(c: Prepared['context'], reduced = c.dataQuality.reduced) {
  const q = c.dataQuality;
  return [
    ...(!q.hasActivity ? ['No recorded activity in this period.'] : []),
    ...(!q.hasComparisonHistory ? ['Comparison history is unavailable or insufficient.'] : []),
    ...(!q.sufficientRecurringHistory ? ['Recurring expense history is unavailable or insufficient.'] : []),
    ...(!q.sufficientAnomalyHistory ? ['Anomaly history is unavailable or insufficient.'] : []),
    ...(c.financialSummary.totalIncome === '0.00' ? ['Income-based rates are undefined.'] : []),
    ...q.unavailableSections.map(section => 'Unavailable section: ' + section),
    ...q.omittedSections.map(section => 'Omitted section: ' + section),
    ...(reduced ? ['Some financial details were omitted.'] : []),
  ];
}

export function normalizeInsights(input: unknown, prepared: Prepared, metadata?: Metadata) {
  const result = financialSchema.validate(input);
  const { context, prompt, evidence } = prepared;
  const seen = new Set<string>();
  const notes = contextLimitations(context, prompt.contextReduced);
  if (!result.insights.length && !notes.length && !result.dataLimitations.length)
    checked('insights', () => fail('empty_result'));
  checked('summary', () => {
    checkProse(result.summary, prepared);
    if (hasTrendClaim(result.summary) && !result.insights.some(i => i.evidenceIds.some(id =>
      id.startsWith('comparison.') || id.startsWith('health.')))) fail('trend_evidence');
  });
  result.dataLimitations.forEach((text,i) => checked('dataLimitations.' + i, () => checkProse(text, prepared)));
  const insights = result.insights.map((item,i) => {
    const path = 'insights.' + i;
    for (const field of ['title','description','recommendation'] as const)
      checked(path + '.' + field, () => checkProse(item[field], prepared));
    const refs = item.evidenceIds.map((id,j) => checked(path + '.evidenceIds.' + j, () => {
      const ref = evidence.get(id);
      if (!ref) throw new AIError('AI_UNKNOWN_EVIDENCE');
      return ref;
    }));
    checked(path, () => checkInsight(item, refs, prepared, path), refs, item);
    const key = [item.category, item.title.trim().toLowerCase().replace(/\s+/g, ' ')].join('|');
    if (seen.has(key)) checked(path + '.title', () => fail('duplicate_insight'));
    seen.add(key);
    const id = createHash('sha256').update(JSON.stringify([context.reportingPeriod, key,
      [...item.evidenceIds].sort()])).digest('hex').slice(0, 20);
    return { id, ...item, evidence: refs.map(({ categories, ...ref }) => ref) };
  }).sort((a,b) => a.priority - b.priority || a.id.localeCompare(b.id));
  return {
    schemaVersion: financialSchema.version, requestId: metadata?.requestId ?? randomUUID(),
    provider: metadata?.provider ?? null, model: metadata?.model ?? null,
    templateId: prompt.templateId, templateVersion: prompt.templateVersion,
    reportingPeriod: context.reportingPeriod, generatedAt: new Date().toISOString(),
    summary: result.summary, insights, dataLimitations: [...new Set([...notes, ...result.dataLimitations])],
    disclaimer, ...(metadata?.usage && { usage: metadata.usage }), durationMs: metadata?.durationMs ?? null,
  };
}
