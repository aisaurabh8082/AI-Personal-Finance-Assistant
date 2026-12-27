import { z } from 'zod';
import type { FinancialContext } from '../context/schema';

export const templateIdSchema = z.enum([
  'FINANCIAL_OVERVIEW', 'SPENDING_ANALYSIS', 'BUDGET_ANALYSIS', 'SAVINGS_ANALYSIS',
  'FINANCIAL_GOALS', 'SPENDING_ANOMALIES', 'COMPREHENSIVE_INSIGHTS',
]);
export type TemplateId = z.infer<typeof templateIdSchema>;
export type Section = Exclude<keyof FinancialContext, 'schemaVersion' | 'generatedAt' | 'currency' | 'timezone'>;
export interface Template {
  templateId: TemplateId;
  version: string;
  description: string;
  task: string;
  required: readonly Section[];
  optional: readonly Section[];
  recommendedMaxOutputTokens: number;
  examples?: string;
}

export const optionsSchema = z.strictObject({
  fewShot: z.boolean().default(false),
  maxPromptBytes: z.number().int().positive().max(32000).default(32000),
});
export type PromptOptions = z.input<typeof optionsSchema>;
export interface FinancialPrompt {
  templateId: TemplateId;
  templateVersion: string;
  contextSchemaVersion: FinancialContext['schemaVersion'];
  instructions: string;
  input: string;
  recommendedMaxOutputTokens: number;
  estimatedInputTokens: number;
  serializedInstructionSizeBytes: number;
  serializedInputSizeBytes: number;
  combinedPromptSizeBytes: number;
  contextReduced: boolean;
}
