import { config } from '../../../config/env';
import { AIError } from '../errors';
import { MAX_INPUT_CHARS, MAX_INSTRUCTION_CHARS } from '../limits';
import { ContextError, contextSchema, limitsSchema, type FinancialContext } from '../context/schema';
import { optimize } from '../context/optimize';
import { sharedInstructions } from './instructions';
import { buildEvidence } from '../structured/evidence';
import { getTemplate } from './registry';
import { optionsSchema, type FinancialPrompt, type PromptOptions, type Section, type Template } from './types';

function validate(source: Partial<FinancialContext>, template: Template) {
  if (!source || typeof source !== 'object' || !source.schemaVersion)
    throw new AIError('AI_INVALID_CONTEXT');
  if (source.schemaVersion !== '1.0') throw new AIError('AI_INCOMPATIBLE_SCHEMA');
  if (template.required.some(key => source[key] == null)) throw new AIError('AI_MISSING_CONTEXT');
  const parsed = contextSchema.safeParse({
    ...source,
    financialComparison: source.financialComparison ?? null,
    financialGoals: source.financialGoals ?? null,
    financialHealth: source.financialHealth ?? null,
    spendingAnalysis: source.spendingAnalysis ?? { patterns: null, topCategories: null },
    budgetAnalysis: source.budgetAnalysis ?? { overall: null, alerts: null, categoryBudgets: null },
    recurringExpenses: source.recurringExpenses ?? null,
    spendingAnomalies: source.spendingAnomalies ?? null,
    ruleBasedInsights: source.ruleBasedInsights ?? null,
  });
  if (!parsed.success || parsed.data.reportingPeriod.startInclusive >= parsed.data.reportingPeriod.endExclusive)
    throw new AIError('AI_INVALID_CONTEXT');
  return parsed.data;
}

function serialize(c: FinancialContext, keys: Set<Section>, comprehensive: boolean) {
  const q = c.dataQuality;
  const health = keys.has('financialHealth');
  const spending = keys.has('spendingAnalysis');
  const budget = keys.has('budgetAnalysis');
  const detection = keys.has('recurringExpenses') || keys.has('spendingAnomalies');
  const omitted = q.omitted;
  const quality = {
    hasActivity: q.hasActivity,
    ...(keys.has('financialComparison') && { hasComparisonHistory: q.hasComparisonHistory }),
    ...(detection && { sufficientRecurringHistory: q.sufficientRecurringHistory,
      sufficientAnomalyHistory: q.sufficientAnomalyHistory }),
    unavailableSections: q.unavailableSections.filter(key => {
      if (key === 'advancedAnalytics') return health || spending || detection;
      if (key === 'topCategories') return spending;
      if (key === 'categoryBudgets' || key === 'budgetAnalysis.overall') return budget;
      return keys.has(key);
    }),
    omittedSections: q.omittedSections.filter(key => key === 'spendingPatterns' ? spending : keys.has(key)),
    omitted: {
      ...(spending && { topCategories: omitted.topCategories }),
      ...(budget && { categoryBudgets: omitted.categoryBudgets, budgetAlerts: omitted.budgetAlerts }),
      ...(keys.has('financialGoals') && { activeGoals: omitted.activeGoals }),
      ...(health && { historicalTrendPoints: omitted.historicalTrendPoints }),
      ...(keys.has('ruleBasedInsights') && { ruleBasedInsights: omitted.ruleBasedInsights }),
      ...(detection && { recurringExpenses: omitted.recurringExpenses, spendingAnomalies: omitted.spendingAnomalies }),
    },
  };
  const selected = Object.fromEntries([...keys].map(key => [key, key === 'dataQuality' ? quality : c[key]]));
  const evidence = buildEvidence(c, keys);
  const allowedCategories = comprehensive ? Object.fromEntries(
    [...evidence].map(([id, ref]) => [id, ref.categories])) : undefined;
  return { evidence, input: JSON.stringify({ schemaVersion: c.schemaVersion, generatedAt: c.generatedAt,
    currency: c.currency, timezone: c.timezone, ...selected,
    approvedEvidenceIds: [...evidence.keys()], allowedCategories }) };
}

export function buildFinancialPrompt(templateId: string, source: FinancialContext,
  options: PromptOptions = {}): FinancialPrompt {
  return prepareFinancialPrompt(templateId, source, options).prompt;
}

export function prepareFinancialPrompt(templateId: string, source: FinancialContext,
  options: PromptOptions = {}) {
  try {
    const template = getTemplate(templateId);
    const parsed = optionsSchema.safeParse(options);
    if (!parsed.success || (parsed.data.fewShot && !template.examples))
      throw new AIError('AI_INVALID_PROMPT_OPTIONS');
    const context = validate(source, template);
    const instructions = [sharedInstructions, template.task,
      ...(parsed.data.fewShot ? [
        'Synthetic examples only. Never copy example amounts or facts into actual insights.',
        template.examples,
      ] : []),
    ].join('\n');
    const serializedInstructionSizeBytes = Buffer.byteLength(instructions);
    const maxBytes = Math.min(MAX_INPUT_CHARS, parsed.data.maxPromptBytes - serializedInstructionSizeBytes);
    if (instructions.length > MAX_INSTRUCTION_CHARS || maxBytes <= 0)
      throw new AIError('AI_PROMPT_TOO_LARGE');

    const keys = new Set([...template.required, ...template.optional]);
    const render = (value: FinancialContext) => serialize(value, keys, templateId === 'COMPREHENSIVE_INSIGHTS');
    const initiallyReduced = context.dataQuality.reduced;
    let {input, evidence} = render(context);
    if (Buffer.byteLength(input) > maxBytes) {
      optimize(context, limitsSchema.parse({ maxBytes }), value => Buffer.byteLength(render(value).input));
      ({input, evidence} = render(context));
    }
    const serializedInputSizeBytes = Buffer.byteLength(input);
    const combinedPromptSizeBytes = serializedInstructionSizeBytes + serializedInputSizeBytes;
    const cap = config.openai.settings?.OPENAI_MAX_OUTPUT_TOKENS ?? config.openai.outputLimit;
    if (!cap) throw new AIError('AI_NOT_CONFIGURED');
    const prompt: FinancialPrompt = {
      templateId: template.templateId, templateVersion: template.version,
      contextSchemaVersion: context.schemaVersion, instructions, input,
      recommendedMaxOutputTokens: Math.min(cap, template.recommendedMaxOutputTokens),
      serializedInstructionSizeBytes, serializedInputSizeBytes, combinedPromptSizeBytes,
      estimatedInputTokens: Math.ceil(combinedPromptSizeBytes / 4),
      contextReduced: initiallyReduced || context.dataQuality.reduced,
    };
    return { prompt, evidence, context };
  } catch (error) {
    if (error instanceof AIError) throw error;
    if (error instanceof ContextError) throw new AIError('AI_PROMPT_TOO_LARGE');
    throw new AIError('AI_PROMPT_FAILED');
  }
}
