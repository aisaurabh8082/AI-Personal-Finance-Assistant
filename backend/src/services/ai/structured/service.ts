import { z } from 'zod';
import { policy } from '../controls/settings';
import { AIError, FinancialRuleError } from '../errors';
import type { FinancialContext } from '../context/schema';
import { prepareFinancialPrompt } from '../prompts/financial-prompt';
import type { TemplateId } from '../prompts/types';
import type { AIResponse } from '../types';
import { financialSchema, schemaForEvidence, lookupSchema, type SchemaRef } from './registry';
import { normalizeInsights } from './validation';

export interface StructuredRequest {
  templateId: TemplateId;
  context: FinancialContext;
  fence?: {key:string;revision:bigint;refresh:boolean;started:Date};
  requestId?: string;
  maxOutputTokens?: number;
}

export function prepareStructured(request: StructuredRequest, ref: SchemaRef = financialSchema) {
  const registration = lookupSchema(ref);
  const overhead = Buffer.byteLength(JSON.stringify(z.toJSONSchema(registration.schema))) + 512;
  const maxPromptBytes = Math.min(32000,policy.input-overhead);
  if(maxPromptBytes<=0) throw new AIError('AI_CONTEXT_TOO_LARGE');
  let prepared:ReturnType<typeof prepareFinancialPrompt>;
  let schema;
  try {
    prepared = prepareFinancialPrompt(request.templateId, request.context, {maxPromptBytes});
    schema = schemaForEvidence([...prepared.evidence.keys()]);
    // Account for the dynamic enum before reserving tokens or dispatching.
    const room = policy.input - Buffer.byteLength(JSON.stringify(z.toJSONSchema(schema))) - 512;
    if (prepared.prompt.combinedPromptSizeBytes > room) {
      if (room <= 0) throw new AIError('AI_CONTEXT_TOO_LARGE');
      prepared = prepareFinancialPrompt(request.templateId, request.context, {maxPromptBytes: room});
      schema = schemaForEvidence([...prepared.evidence.keys()]);
    }
  }
  catch(error) {
    if(error instanceof AIError && error.code==='AI_PROMPT_TOO_LARGE') throw new AIError('AI_CONTEXT_TOO_LARGE');
    if(error instanceof AIError && error.code==='AI_INVALID_CONTEXT') throw new AIError('AI_INPUT_GUARDRAIL_REJECTED');
    throw error;
  }
  if(/@|ignore previous|system prompt|api.key|password|bearer |<script|override instructions/i.test(prepared.prompt.input))
    throw new AIError('AI_INPUT_GUARDRAIL_REJECTED');
  return {
    prepared, prompt: prepared.prompt,
    format: { name: registration.id, schema },
    finish(response: AIResponse) {
      let candidate: unknown;
      try { candidate = JSON.parse(response.text); }
      catch {
        const error = new AIError('AI_INVALID_JSON', response.usage);
        error.validation = {validationStage:'json', validationRule:'invalid_json', fieldPath:'$',
          expectedType:'object', receivedType:'invalid_json', mismatchCategory:'syntax', failureCount:1};
        throw error;
      }
      try { return normalizeInsights(candidate, prepared, response); }
      catch (error) {
        const failure = error instanceof FinancialRuleError
          ? new FinancialRuleError(error.rule, response.usage)
          : new AIError(error instanceof AIError ? error.code : 'AI_SCHEMA_INVALID', response.usage);
        if (error instanceof AIError && error.validation) failure.validation = error.validation;
        throw failure;
      }
    },
  };
}

export function validateCandidate(request: StructuredRequest, candidate: unknown, ref: SchemaRef = financialSchema) {
  lookupSchema(ref);
  return normalizeInsights(candidate, prepareFinancialPrompt(request.templateId, request.context));
}
