import { Diagnostic, internalFailure, safeModel } from './diagnostics';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { config } from '../../config/env';
import { AIError } from './errors';
import { MAX_INPUT_CHARS, MAX_INSTRUCTION_CHARS } from './limits';
import { skipped, Tracker } from './usage/tracking';
import { getTemplate } from './prompts/registry';
import { financialSchema } from './structured/registry';
import { supportsStructured, OpenAIProvider } from './openai-provider';
import type { AIProvider, AIRequest, AIResponse, ProviderRequest, ProviderToolCall } from './types';
import { prepareStructured, type StructuredRequest } from './structured/service';
import type { SchemaRef } from './structured/registry';

const featureId = z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/);
const requestSchema = z.strictObject({
  userId: z.uuid(),
  feature: featureId,
  requestId: z.uuid().optional(),
  input: z.union([z.string().max(MAX_INPUT_CHARS).refine(value => value.trim().length > 0), z.array(z.record(z.string(), z.unknown())).min(1).max(100)]),
  instructions: z.string().max(MAX_INSTRUCTION_CHARS).refine(value => value.trim().length > 0).optional(),
  maxOutputTokens: z.number().int().positive().optional(),
  reservationScope: z.string().max(128).optional(),
});

export function textAdmissionPlan(
  request: Pick<AIRequest, 'userId' | 'feature' | 'input' | 'instructions' | 'maxOutputTokens' | 'reservationScope'>,
  model: string,
) {
  const keyParts = [request.userId, request.feature, model, request.input];
  if (request.reservationScope !== undefined) keyParts.push(request.reservationScope);
  return {
    key: createHash('sha256').update(JSON.stringify(keyParts)).digest('hex'),
    input: Buffer.byteLength(typeof request.input === 'string' ? request.input : JSON.stringify(request.input)) + Buffer.byteLength(request.instructions ?? '') + 512,
    output: request.maxOutputTokens ?? 0,
  };
}

// OpenAI is currently the only backend provider.
const provider: AIProvider = new OpenAIProvider();

export async function generateText(request: AIRequest, signal?: AbortSignal): Promise<AIResponse> {
  return execute(request, response => {
    if (request.feature === 'connection-test' && response.text !== 'CONNECTED')
      throw new AIError('AI_EMPTY_RESPONSE', response.usage);
    return response;
  }, undefined, signal);
}

export async function generateChatText(
  request: AIRequest,
  signal: AbortSignal | undefined,
  validateText: (text: string) => string,
  preReserved: boolean,
  promptVersion: string,
) {
  return execute<AIResponse>(request, response => ({ ...response, text: validateText(response.text) }),
    undefined, signal, { templateId: 'chat', templateVersion: promptVersion }, undefined,
    { requestAlreadyTracked: true, allowRetries: false, preReserved, retryOutputLimit: true });
}

export async function generateChatWithTools(
  request: AIRequest,
  signal: AbortSignal | undefined,
  validateText: (text: string) => string,
  preReserved: boolean,
  promptVersion: string,
  tools: NonNullable<ProviderRequest['tools']>,
  executeTool: (call: ProviderToolCall) => Promise<unknown>,
) {
  return execute<AIResponse>(request, response => ({ ...response, text: validateText(response.text) }),
    undefined, signal, { templateId: 'chat', templateVersion: promptVersion }, undefined,
    { requestAlreadyTracked: true, allowRetries: false, preReserved, tools, executeTool });
}

export async function generateStructured(request: StructuredRequest & { userId: string }, schema?: SchemaRef, signal?: AbortSignal) {
  const start = performance.now();
  let prepared: ReturnType<typeof prepareStructured>;
  try { prepared = prepareStructured(request, schema); }
  catch (error) {
    const model = config.openai.settings?.OPENAI_MODEL;
    const template = financialSchema.templates.find(t => t === request.templateId);
    const id=z.uuid().safeParse(request.requestId).data ?? randomUUID();
    const diagnostic=new Diagnostic(id,model,config.openai.structuredLimit);
    diagnostic.stage='prompt_preparation';
    const failure=internalFailure(error,'AI_PROMPT_FAILED');
    diagnostic.failure(error,failure);
    try { await skipped({ id, userId: request.userId,
      feature: 'financial-insights', provider: provider.name, ...(model && { model }),
      ...(template && { templateId: template, templateVersion: getTemplate(template).version }) },
      Math.round(performance.now() - start),failure.code); }
    catch(writeError){
      diagnostic.stage='record_rejection';
      diagnostic.failure(writeError,internalFailure(writeError,'AI_TRACKING_FAILED'));
    }
    throw failure;
  }
  const { prompt, format, finish } = prepared;
  return execute({
    userId: request.userId, feature: 'financial-insights', instructions: prompt.instructions, input: prompt.input,
    ...(request.requestId !== undefined && { requestId: request.requestId }),
    ...(request.maxOutputTokens !== undefined && { maxOutputTokens: request.maxOutputTokens }),
  }, finish, format, signal, { templateId: request.templateId, templateVersion: getTemplate(request.templateId).version,
    schemaVersion: (schema ?? financialSchema).version },request.fence);
}

async function execute<T>(request: AIRequest, finish: (response: AIResponse) => T,
  format?: ProviderRequest['format'], signal?: AbortSignal, template?: {templateId:string;templateVersion:string;schemaVersion?:string},
  fence?:StructuredRequest['fence'], options: {
    requestAlreadyTracked?:boolean;allowRetries?:boolean;preReserved?:boolean;retryOutputLimit?:boolean;
    tools?: NonNullable<ProviderRequest['tools']>;
    executeTool?: (call: import('./types').ProviderToolCall) => Promise<unknown>;
  } = {}): Promise<T & { estimatedCostUsd?: string | null }> {
  const start = performance.now();
  const startedAt = new Date().toISOString();
  const { enabled, settings } = config.openai;
  const parsed = requestSchema.safeParse(request);
  const requestId = z.uuid().safeParse(request?.requestId).data ?? randomUUID();
  const feature = featureId.safeParse(request?.feature).data ?? 'invalid';
  const model = settings?.OPENAI_MODEL;
  const metadata = { requestId, provider: provider.name, model };
  const elapsed = () => Math.round(performance.now() - start);
  const tracker = new Tracker({ id: requestId, userId: request.userId, provider: provider.name,
    ...(model && { model }), feature, ...template, ...(fence && {cacheHit:false}) },options.preReserved);
  const diagnostic=new Diagnostic(requestId,model,format?config.openai.structuredLimit:settings?.OPENAI_MAX_OUTPUT_TOKENS);
  async function persist<R>(write: () => Promise<R>) {
    try { return await write(); }
    catch (error) {
      if(error instanceof AIError) throw error;
      const failure=internalFailure(error,'AI_TRACKING_FAILED');
      diagnostic.failure(error,failure);
      throw failure;
    }
  }
  if (template) diagnostic.versions = template;
  let attempts = 0;
  function log(durationMs: number, error?: AIError, usage = error?.usage) {
    console.info(JSON.stringify({
      ...metadata, model:safeModel(model), startedAt, feature, attempts, durationMs, usage,
      status: error ? 'failed' : 'completed', errorCode: error?.code,
    }));
  }

  diagnostic.stage='record_request';
  if(!options.requestAlreadyTracked) await persist(() => tracker.begin());
  diagnostic.stage='preflight';
  try {
    if (!enabled) throw new AIError('AI_DISABLED');
    if (!settings || !model) throw new AIError('AI_NOT_CONFIGURED');
    if (!parsed.success) throw new AIError('AI_INVALID_REQUEST');
    const cap = format ? config.openai.structuredLimit : settings.OPENAI_MAX_OUTPUT_TOKENS;
    if (!cap) throw new AIError('AI_OUTPUT_LIMIT');
    const { input, instructions } = parsed.data;
    let maxOutputTokens = parsed.data.maxOutputTokens ?? cap;
    if (format && (maxOutputTokens < 1600 || maxOutputTokens > cap)) throw new AIError('AI_OUTPUT_LIMIT');
    if (maxOutputTokens > cap) throw new AIError('AI_INVALID_REQUEST');

    if (format && !supportsStructured(model)) throw new AIError('AI_UNSUPPORTED_STRUCTURED_MODEL');
    let currentInput: AIRequest['input'] = input;
    const seenCalls = new Set<string>();
    let toolCallsUsed = 0;
    let rounds = 0;
    let aggregateUsage: AIResponse['usage'];
    while (true) {
      if (signal?.aborted) throw new AIError('AI_CANCELLED');
      attempts++;
      diagnostic.outputLimit=maxOutputTokens;
      diagnostic.stage='schema_estimate';
      const plan=textAdmissionPlan({
        userId:request.userId,feature,input,...(instructions !== undefined && {instructions}),maxOutputTokens,
        ...(parsed.data.reservationScope!==undefined && {reservationScope:parsed.data.reservationScope}),
      },model);
      if(format)plan.input+=Buffer.byteLength(JSON.stringify(z.toJSONSchema(format.schema)));
      diagnostic.stage='reserve_and_track';
      // The logical request owns one active reservation. Follow-up tool rounds
      // create attempts against that reservation and must not reserve again.
      await persist(() => tracker.start(attempts,{...plan,...fence},
        attempts > 1 || (attempts === 1 && !!options.preReserved)));
      try {
        const result = await provider.generate({
          diagnostic, capture: tracker.capture, model, input: currentInput, maxOutputTokens, ...(instructions && { instructions }), ...(format && { format }),
          ...(options.tools && { tools: options.tools }),
        }, signal);
        if (result.usage) aggregateUsage = Object.fromEntries(Object.entries({
          inputTokens: (aggregateUsage?.inputTokens ?? 0) + (result.usage.inputTokens ?? 0),
          outputTokens: (aggregateUsage?.outputTokens ?? 0) + (result.usage.outputTokens ?? 0),
          totalTokens: (aggregateUsage?.totalTokens ?? 0) + (result.usage.totalTokens ?? 0),
        }).filter(([, value]) => value > 0)) as AIResponse['usage'];
        if (options.tools && options.executeTool && result.toolCalls?.length) {
          rounds++;
          if (rounds > config.chatTools.maxRounds || attempts >= config.chatTools.maxRequests || toolCallsUsed + result.toolCalls.length > config.chatTools.maxCalls)
            throw new AIError('AI_OUTPUT_LIMIT');
          const outputs: Record<string, unknown>[] = [];
          for (const call of result.toolCalls) {
            const key = `${call.name}:${call.arguments}`;
            if (seenCalls.has(key)) throw new AIError('AI_OUTPUT_GUARDRAIL_REJECTED');
            seenCalls.add(key); toolCallsUsed++;
            let value: unknown;
            try { value = await options.executeTool(call); }
            catch (error) { value = { error: error instanceof AIError ? error.code : 'TOOL_FAILED' }; }
            const serialized = JSON.stringify(value);
            if (Buffer.byteLength(serialized) > 32_000) throw new AIError('AI_OUTPUT_LIMIT');
            outputs.push({ type: 'function_call_output', call_id: call.callId, output: serialized });
          }
          currentInput = [
            ...(Array.isArray(currentInput) ? currentInput : [{ role: 'user', content: currentInput }]),
            ...(result.providerItems ?? []), ...outputs,
          ] as AIRequest['input'];
          await persist(() => tracker.finishAttempt(elapsed()));
          continue;
        }
        const durationMs = elapsed();
        diagnostic.stage='output_validation';
        const output = finish({ ...metadata, model, ...result, ...(aggregateUsage && { usage: aggregateUsage }), status: 'completed', durationMs });
        diagnostic.stage='usage_settlement';
        const estimatedCostUsd = await persist(() => tracker.finish(elapsed()));
        log(durationMs, undefined, result.usage);
        return { ...output, ...(format && { estimatedCostUsd }) };
      } catch (error) {
        if (error instanceof AIError && error.code === 'AI_OUTPUT_LIMIT' && options.retryOutputLimit && attempts === 1 && maxOutputTokens < cap) {
          maxOutputTokens = cap;
          continue;
        }
        if (options.allowRetries===false || format || feature==='connection-test'
            || !(error instanceof AIError) || !error.temporary || attempts > settings.OPENAI_MAX_RETRIES)
          throw error;
        await persist(() => tracker.finish(elapsed(), error.code, true));
        await delay(500 * 2 ** (attempts - 1), undefined, signal ? { signal } : {});
      }
    }
  } catch (error) {
    if (error instanceof AIError && ['AI_TRACKING_FAILED','AI_DATABASE_SCHEMA'].includes(error.code)) throw error;
    const failure = signal?.aborted ? new AIError('AI_CANCELLED')
      : internalFailure(error,diagnostic.stage.startsWith('schema_')?'AI_SCHEMA_CONFIGURATION':'AI_INTERNAL_ERROR');
    diagnostic.failure(error,failure);
    diagnostic.stage='usage_settlement';
    await persist(() => tracker.finish(elapsed(), failure.code,false,failure.retryAfter));
    log(elapsed(), failure);
    throw failure;
  }
}
