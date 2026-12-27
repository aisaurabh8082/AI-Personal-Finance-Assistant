import { z } from 'zod';
import { AIError } from '../errors';
import { templateIdSchema } from '../prompts/types';

export const categories = z.enum(['OVERVIEW', 'INCOME', 'SPENDING', 'SAVINGS', 'BUDGET',
  'FINANCIAL_GOALS', 'RECURRING_EXPENSES', 'SPENDING_ANOMALIES', 'FINANCIAL_HEALTH']);
export const severities = z.enum(['POSITIVE', 'INFORMATIONAL', 'WARNING', 'CRITICAL']);
export type Category = z.infer<typeof categories>;
const prose = (limit: number) => z.string().min(1).max(limit);
export const insightsSchema = z.strictObject({
  summary: prose(240),
  insights: z.array(z.strictObject({
    category: categories,
    severity: severities,
    title: prose(72),
    description: prose(200),
    evidenceIds: z.array(prose(96)).min(1).max(4),
    recommendation: prose(160),
    priority: z.number().int().min(1).max(5),
  })).max(3),
  dataLimitations: z.array(prose(140)).max(4),
});
// The provider and validator share the optimized, request-local registry.
export function schemaForEvidence(ids: string[]) {
  const item = insightsSchema.shape.insights.element.extend({
    evidenceIds: z.array(z.enum(ids)).min(1).max(4),
  });
  return insightsSchema.extend({ insights: z.array(item).max(3) });
}
export type Candidate = z.infer<typeof insightsSchema>;
export const financialSchema = {
  id: 'FINANCIAL_INSIGHTS', version: '1.0.0', templates: templateIdSchema.options,
  schema: insightsSchema,
  validate(input: unknown) {
    const result = insightsSchema.safeParse(input);
    if (!result.success) {
      const issue = result.error.issues[0]!;
      // Only schema-owned paths. Never copy Zod messages, input values or unknown keys.
      const fields = new Set([...Object.keys(insightsSchema.shape),
        ...Object.keys(insightsSchema.shape.insights.element.shape)]);
      const path = issue.path.filter(k => typeof k === 'number' || fields.has(String(k)));
      const received = path.reduce<unknown>((obj,k) => (obj as Record<PropertyKey,unknown>)?.[k], input);
      const error = new AIError('AI_SCHEMA_INVALID');
      const key = path.at(-1);
      const type = !path.length || (typeof key === 'number' && path.at(-2) === 'insights') ? 'object'
        : ['insights','dataLimitations','evidenceIds'].includes(String(key)) ? 'array'
        : key === 'priority' ? 'number' : 'string';
      error.validation = {validationStage:'schema', validationRule:issue.code,
        fieldPath:['$',...path].join('.'), expectedType:type,
        receivedType:received === null ? 'null' : Array.isArray(received) ? 'array' : typeof received,
        mismatchCategory:issue.code, failureCount:result.error.issues.length};
      throw error;
    }
    return result.data;
  },
};
export type SchemaRef = { id: string; version: string };
export function lookupSchema(ref: SchemaRef) {
  if (ref?.id !== financialSchema.id) throw new AIError('AI_UNSUPPORTED_SCHEMA');
  if (ref.version !== financialSchema.version) throw new AIError('AI_SCHEMA_VERSION');
  return financialSchema;
}
export function listSchemas() {
  const { id, version, templates } = financialSchema;
  return [{ id, version, templates, categories: categories.options, severities: severities.options }];
}
