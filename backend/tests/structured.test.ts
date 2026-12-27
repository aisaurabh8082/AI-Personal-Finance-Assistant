import './guard.cjs';
import { randomUUID } from 'node:crypto';
import { APIConnectionTimeoutError } from 'openai';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { config, readOpenAIConfig } from '../src/config/env';
import { generateStructured } from '../src/services/ai/ai.service';
import { lookupSchema, financialSchema } from '../src/services/ai/structured/registry';
import { validateCandidate } from '../src/services/ai/structured/service';
import { prepareFinancialPrompt } from '../src/services/ai/prompts/financial-prompt';
import { fixture } from './prompt-evaluation';

const create = vi.hoisted(() => vi.fn());
vi.mock('../src/config/openai', () => ({ getOpenAIClient: () => ({ responses: { create } }) }));
const original = config.openai;
const env = { OPENAI_API_KEY: 'test-secret', OPENAI_ENABLED: 'true', OPENAI_MODEL: 'gpt-6-luna',
  OPENAI_STRUCTURED_MAX_OUTPUT_TOKENS: '2000', OPENAI_MAX_RETRIES: '1' };
const request = { userId: randomUUID(), templateId: 'COMPREHENSIVE_INSIGHTS' as const, context: fixture };
const item = { category: 'SAVINGS', severity: 'WARNING', title: 'Savings deficit',
  description: 'Expenses exceed income.', recommendation: 'Review flexible costs.',
  priority: 2, evidenceIds: ['summary.netSavings'] };
const valid = { summary: 'Savings are negative.', insights: [item], dataLimitations: [] };
const usage = { input_tokens: 123, output_tokens: 100, total_tokens: 223 };
const response = { status: 'completed', output_text: JSON.stringify(valid) };
const validate = (changes: object) => validateCandidate(request, { ...valid, insights: [{ ...item, ...changes }] });
const logs: string[] = [];
beforeEach(() => {
  config.openai = readOpenAIConfig(env);
  create.mockReset();
  logs.length = 0;
  vi.spyOn(console,'info').mockImplementation(s => { logs.push(s); });
});
afterEach(() => {
  vi.restoreAllMocks();
  config.openai = original;
  expect(logs.join()).not.toMatch(/test-secret|Savings deficit|Expenses exceed|private|approvedEvidenceIds/);
});

test('strict Responses format, usage, stable identity, metadata and exact negative evidence', async () => {
  const requestId = randomUUID();
  create.mockResolvedValue({ ...response, usage });
  const r = await generateStructured({ ...request, requestId });
  expect(create).toHaveBeenCalledTimes(1);
  const params = create.mock.calls[0]![0];
  expect(params).toMatchObject({ store: false, model: env.OPENAI_MODEL, max_output_tokens: 2000,
    text: { format: { type: 'json_schema', strict: true, name: financialSchema.id, schema: {
      additionalProperties: false, required: ['summary', 'insights', 'dataLimitations'],
      properties: { insights: { items: { additionalProperties: false } } },
    } } } });
  const input = JSON.parse(params.input);
  expect(input.approvedEvidenceIds).toContain('summary.netSavings');
  expect(input.allowedCategories['summary.netSavings']).toContain('SAVINGS');
  expect(params.text.format.schema.properties.insights.items.properties.evidenceIds.items.enum)
    .toEqual(input.approvedEvidenceIds);
  expect(r).toMatchObject({ requestId, provider: 'openai', model: env.OPENAI_MODEL, schemaVersion: '1.0.0',
    durationMs: expect.any(Number), usage: { totalTokens: 223 }, reportingPeriod: fixture.reportingPeriod });
  expect(r.insights[0]!.evidence[0]).toMatchObject({ value: '-350.00', unit: 'INR' });
  expect(r.insights[0]!.id).toBe(validate({}).insights[0]!.id);
  expect(r).not.toHaveProperty('text');
  expect(r.dataLimitations).toContain('Income-based rates are undefined.');
});

test('no usage is invented and priorities are sorted', async () => {
  const income = { ...item, priority: 1, category: 'INCOME', title: 'Check income',
    evidenceIds: ['summary.totalIncome'] };
  create.mockResolvedValue({ ...response, output_text: JSON.stringify({ ...valid, insights: [item, income] }) });
  const r = await generateStructured(request);
  expect(r.usage).toBeUndefined();
  expect(r.insights[0]!.evidence[0]!.value).toBe('0.00');
});

test.each([
  { severity: 'low' }, { category: 'UNKNOWN' }, { priority: 0 }, { priority: 6 },
  { title: '' }, { recommendation: undefined }, { evidenceIds: [] }, { amount: '999' },
])('strict shape rejects %#', changes => {
  expect(() => validate(changes)).toThrowError(expect.objectContaining({ code: 'AI_SCHEMA_INVALID' }));
});

test.each([
  { severity: 'POSITIVE' }, { category: 'BUDGET' }, { evidenceIds: ['summary.netSavings','summary.netSavings'] },
  { description: 'Confirmed fraud' }, { description: 'Guaranteed returns' },
  { description: 'Savings rate is zero' }, { description: 'Positive savings' },
  { description: 'Projected savings of INR 500' }, { description: 'Your budget is available cash' },
  { category: 'INCOME', evidenceIds: ['summary.totalIncome'], severity: 'CRITICAL' },
])('business constraints reject %#', changes => {
  expect(() => validate(changes)).toThrowError(expect.objectContaining({ code: 'AI_BUSINESS_RULE' }));
});

test.each(['summary.savingsRate','budget.utilization','goals.overallProgress',
  'recurring.0.estimatedMonthlyCost','anomalies.0.expenseMultiplier','comparison.income.absoluteChange','other.private'])(
  'unknown or unavailable evidence %s', id => {
    expect(() => validate({ evidenceIds: [id] })).toThrowError(expect.objectContaining({ code: 'AI_UNKNOWN_EVIDENCE' }));
  });

test('empty output with limited history, duplicate and excessive insights', () => {
  expect(validateCandidate(request, { ...valid, summary: 'Limited history.', insights: [] }).insights).toEqual([]);
  for (const count of [2,4]) expect(() => validateCandidate(request, {
    ...valid, insights: Array(count).fill(item),
  })).toThrow();
});

test('schema registry rejects unsupported IDs and versions', () => {
  expect(lookupSchema(financialSchema).templates).toHaveLength(7);
  expect(() => lookupSchema({ id: 'other', version: '1' })).toThrowError(expect.objectContaining({ code: 'AI_UNSUPPORTED_SCHEMA' }));
  expect(() => lookupSchema({ id: financialSchema.id, version: '2' })).toThrowError(expect.objectContaining({ code: 'AI_SCHEMA_VERSION' }));
});

test('budget claims follow exact remaining amount, including when utilization rounds to the limit', () => {
  const context = structuredClone(fixture);
  context.budgetAnalysis.overall = { totalConfiguredBudget: '349.99', actualExpenses: '350.00',
    remainingBudget: '-0.01', utilization: 100, budgetedMonths: 1, monthsWithoutBudgets: 0,
    monthsExceeded: 1, budgetConsistency: 0 };
  const budget = { ...item, category: 'BUDGET', title: 'Review the limit', description: 'Budget exceeded.',
    evidenceIds: ['budget.remainingBudget'] };
  const check = (description: string) => validateCandidate({ ...request, context },
    { ...valid, insights: [{ ...budget, description }] });
  expect(check('Budget exceeded.').insights[0]!.evidence[0]!.value).toBe('-0.01');
  expect(() => check('Within budget.')).toThrow();
});

test('stale goal and out-of-period anomaly evidence fail closed', () => {
  const context = structuredClone(fixture);
  context.financialGoals!.snapshotDate = '2024-01-01';
  expect(() => validateCandidate({ ...request, context }, valid)).toThrowError(expect.objectContaining({ code: 'AI_INVALID_CONTEXT' }));
  context.financialGoals = null;
  context.dataQuality.sufficientAnomalyHistory = true;
  context.spendingAnomalies = [{ date: '2024-02-01', category: 'C1', amount: '350.00',
    historicalMedian: '10.00', absoluteDifference: '340.00', expenseMultiplier: 35, baselineObservationCount: 6 }];
  expect(() => validateCandidate({ ...request, context }, valid)).toThrowError(expect.objectContaining({ code: 'AI_INVALID_CONTEXT' }));
});

test('optimized-out evidence cannot be referenced', () => {
  const context = structuredClone(fixture);
  context.spendingAnalysis.topCategories = Array.from({ length: 20 }, (_,i) => ({
    category: 'C' + (i+1), expenseAmount: '1.00', percentage: 5, transactionCount: 1,
  }));
  const full = prepareFinancialPrompt(request.templateId, context);
  const small = prepareFinancialPrompt(request.templateId, context, { maxPromptBytes: full.prompt.combinedPromptSizeBytes - 600 });
  expect(small.evidence.has('spending.C20.expenseAmount')).toBe(false);
  expect([...small.evidence.keys()]).toEqual(JSON.parse(small.prompt.input).approvedEvidenceIds);
});

test.each([
  [{ output_text: 'private' }, 'AI_INVALID_JSON'],
  [{ output_text: '{}' }, 'AI_SCHEMA_INVALID'],
  [{ output_text: ' ' }, 'AI_EMPTY_RESPONSE'],
  [{ status: 'incomplete', output_text: '{' }, 'AI_INCOMPLETE_RESPONSE'],
  [{ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }, 'AI_OUTPUT_LIMIT'],
  [{ output_text: 'private', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'private' }] }] }, 'AI_REFUSAL'],
  [{ status: 'failed' }, 'AI_PROVIDER_ERROR'],
] as const)('preserves failure usage without repairs %#', async (change,code) => {
  create.mockResolvedValue({ ...response, ...change, usage });
  await expect(generateStructured(request)).rejects.toMatchObject({ code, usage: { totalTokens: 223 } });
  expect(create).toHaveBeenCalledTimes(1);
  expect(JSON.parse(logs[0]!)).toMatchObject({ status: 'failed', errorCode: code });
});

test('model and budget fail closed before dispatch', async () => {
  config.openai = readOpenAIConfig({ ...env, OPENAI_MODEL: 'legacy' });
  await expect(generateStructured(request)).rejects.toMatchObject({ code: 'AI_UNSUPPORTED_STRUCTURED_MODEL' });
  for (const cap of ['100', '', '5000']) {
    config.openai = readOpenAIConfig({ ...env, OPENAI_STRUCTURED_MAX_OUTPUT_TOKENS: cap });
    await expect(generateStructured(request)).rejects.toMatchObject({ code: 'AI_OUTPUT_LIMIT' });
  }
  expect(create).not.toHaveBeenCalled();
});

test('timeout and provider errors remain sanitized', async () => {
  config.openai = readOpenAIConfig({ ...env, OPENAI_MAX_RETRIES: '0' });
  create.mockRejectedValueOnce(new APIConnectionTimeoutError()).mockRejectedValueOnce(new Error('private'));
  await expect(generateStructured(request)).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
  await expect(generateStructured(request)).rejects.toMatchObject({ code: 'AI_PROVIDER_ERROR' });
});

vi.mock('../src/services/ai/usage/tracking', () => ({
  skipped: vi.fn(),
  Tracker: class {
    async begin() {}
    async start() {}
    capture() {}
    async finish() { return null; }
  },
}));

test('SDK emits closed strict objects with required fields and registered enums',async()=>{
  create.mockResolvedValueOnce({...response,usage})
  await generateStructured(request)
  const {schema}=create.mock.calls[0]![0].text.format
  const item=schema.properties.insights.items
  for(const obj of [schema,item]){
    expect(obj.type).toBe('object')
    expect(obj.additionalProperties).toBe(false)
    expect([...obj.required].sort()).toEqual(Object.keys(obj.properties).sort())
  }
  expect(item.properties.category.enum).toEqual(financialSchema.schema.shape.insights.element.shape.category.options)
  expect(item.properties.severity.enum).toEqual(['POSITIVE','INFORMATIONAL','WARNING','CRITICAL'])
  expect(item.properties.evidenceIds.items.type).toBe('string')
  expect(schema.properties.dataLimitations.items.type).toBe('string')
})

test('category mismatch logs only a rule identifier and preserves billed usage without retries', async () => {
  const diag = vi.spyOn(console, 'error').mockImplementation(() => {});
  const bad = { ...item, category: 'BUDGET', title: 'Private example' };
  create.mockResolvedValue({ ...response, usage, output_text: JSON.stringify({ ...valid, insights: [bad] }) });
  await expect(generateStructured(request)).rejects.toMatchObject({
    code: 'AI_BUSINESS_RULE', rule: 'category_mismatch', usage: expect.any(Object),
  });
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0]![0].instructions).toContain('budget.* only for BUDGET');
  expect(JSON.parse(diag.mock.calls[0]![0])).toMatchObject({
    stage: 'output_validation', validationRule: 'category_mismatch', validationStage: 'evidence',
    fieldPath: '$.insights.0.evidenceIds.0', evidenceId: 'summary.netSavings', failureCount: 1,
    promptVersion: '1.3.0', schemaVersion: '1.0.0', expectedType: 'string', receivedType: 'string',
  });
  expect(JSON.stringify(diag.mock.calls)).not.toContain('Private example');
});

test('equivalent amounts and unrounded rates produce canonical trusted evidence', () => {
  const context = structuredClone(fixture);
  Object.assign(context.financialSummary, { totalIncome: '0.3000', totalExpenses: 0.1,
    netSavings: '0.2', savingsRate: 200/3, expenseToIncomeRatio: 100/3 });
  const { evidence } = prepareFinancialPrompt(request.templateId, context);
  expect(evidence.get('summary.netSavings')?.value).toBe('0.20');
  expect(evidence.get('summary.savingsRate')?.value).toBe(66.67);
  for (const change of [{savingsRate:66.66}, {netSavings:'0.21'}, {totalExpenses:'0.101'}]) {
    expect(() => prepareFinancialPrompt(request.templateId, {...context,
      financialSummary: {...context.financialSummary, ...change}})).toThrow();
  }
});

test('invalid period and inconsistent zero-income rates fail before dispatch', async () => {
  for (const patch of [
    {reportingPeriod:{...fixture.reportingPeriod,endExclusive:fixture.reportingPeriod.startInclusive}},
    {financialSummary:{...fixture.financialSummary,savingsRate:0}},
  ]) await expect(generateStructured({...request,context:{...fixture,...patch}}))
    .rejects.toMatchObject({code:'AI_INPUT_GUARDRAIL_REJECTED'});
  expect(create).not.toHaveBeenCalled();
});

test('an explicit history limitation is distinct from a trend claim', () => {
  expect(validate({description:'No trend can be established.'}).insights).toHaveLength(1);
  expect(() => validate({description:'No trend can be established. Spending increased.'})).toThrow();
  expect(() => validate({recommendation:'You will save more.'})).toThrow();
  expect(() => validate({recommendation:'Review flexible costs.'})).not.toThrow();
});

test('schema and unknown references log safe paths without copying values', async () => {
  const diag = vi.spyOn(console,'error').mockImplementation(()=>{});
  for (const [evidenceIds,rule,type] of [[null,'invalid_type','null'],[['private.example'],'unknown_evidence','string']] as const) {
    create.mockResolvedValueOnce({...response,usage,output_text:JSON.stringify({...valid,insights:[{...item,evidenceIds}]})});
    await expect(generateStructured(request)).rejects.toThrow();
    expect(JSON.parse(diag.mock.calls.at(-1)![0])).toMatchObject({
      validationRule:rule, receivedType:type, fieldPath:expect.stringContaining('insights.0.evidenceIds'),
    });
  }
  expect(JSON.stringify(diag.mock.calls)).not.toContain('private.example');
  expect(create).toHaveBeenCalledTimes(2);
});
