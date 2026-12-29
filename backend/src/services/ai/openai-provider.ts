import { APIConnectionError, APIConnectionTimeoutError, APIUserAbortError } from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { config } from '../../config/env';
import { getOpenAIClient } from '../../config/openai';
import { AIError } from './errors';
import type { AIProvider, AIUsage, ProviderRequest, ProviderToolCall } from './types';

function normalize(error: unknown, usage?: AIUsage): AIError {
  const { status, code, type } = (error ?? {}) as { status?: number; code?: string; type?: string };
  if (error instanceof APIUserAbortError) return new AIError('AI_CANCELLED', usage);
  if (status === 401 || code === 'invalid_api_key') return new AIError('AI_INVALID_API_KEY', usage);
  if (code === 'insufficient_quota' || type === 'insufficient_quota' || code === 'billing_hard_limit_reached')
    return new AIError('AI_INSUFFICIENT_QUOTA', usage);
  if (code === 'invalid_json_schema' || code === 'invalid_schema') return new AIError('AI_SCHEMA_CONFIGURATION',usage);
  if (code === 'context_length_exceeded') return new AIError('AI_CONTEXT_TOO_LARGE',usage);
  if (status === 403 && code !== 'model_not_found' && code !== 'unsupported_model') return new AIError('AI_ACCESS_DENIED',usage);
  if (status === 404 || code === 'model_not_found' || code === 'unsupported_model')
    return new AIError('AI_MODEL_UNAVAILABLE', usage);
  if (status === 400 || status === 422 || (!status && type === 'invalid_request_error'))
    return new AIError('AI_INVALID_REQUEST', usage);
  if (error instanceof APIConnectionTimeoutError || status === 408 || status === 504)
    return new AIError('AI_TIMEOUT', usage, true);
  if (error instanceof APIConnectionError) return new AIError('AI_NETWORK_ERROR', usage, true);
  if (status === 429 || code === 'rate_limit_exceeded') {
    const header=(error as {headers?:Headers}).headers?.get?.('retry-after');
    const seconds=header && /^\d+$/.test(header)?Number(header):Math.ceil((Date.parse(header??'')-Date.now())/1000);
    return new AIError('AI_RATE_LIMITED',usage,true,seconds>0?Math.min(seconds,86400):60);
  }
  if ((status && status>=500) || code==='server_error' || code==='service_unavailable')
    return new AIError('AI_PROVIDER_UNAVAILABLE',usage,true);
  return new AIError('AI_PROVIDER_ERROR',usage);
}

export function supportsStructured(model: string) {
  return ['gpt-6-luna', 'gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini'].includes(model);
}

export class OpenAIProvider implements AIProvider {
  readonly name = 'openai';

  async generate(request: ProviderRequest, signal?: AbortSignal) {
    const settings = config.openai.settings;
    if (!settings) throw new AIError('AI_NOT_CONFIGURED');
    if (request.format && !supportsStructured(request.model))
      throw new AIError('AI_UNSUPPORTED_STRUCTURED_MODEL');
    request.diagnostic.stage='schema_format';
    const params = {
      ...(request.format && { text: { format: zodTextFormat(request.format.schema, request.format.name) } }),
      model: request.model,
      input: request.input,
      ...(request.instructions !== undefined && { instructions: request.instructions }),
      ...(request.tools && { tools: request.tools }),
      max_output_tokens: request.maxOutputTokens,
      store: false,
    };
    request.diagnostic.stage='provider_client';
    try {
      const client = getOpenAIClient(settings);
      request.diagnostic.stage='provider_request';
      const pending = (signal
        ? client.responses.create(params as any, { signal })
        : client.responses.create(params as any));
      // SDK promises expose transport metadata separately from the response body.
      const envelope=typeof pending.withResponse==='function' ? await pending.withResponse() : undefined;
      const result=envelope ? envelope.data : await pending;
      request.diagnostic.stage='provider_response';
      request.diagnostic.provider(result,envelope?.response.status);
      const raw = result.usage;
      const usage: AIUsage | undefined = raw ? {} : undefined;
      let unsupported = !!result.service_tier && result.service_tier !== 'default';
      if (raw && usage) {
        const valid = (n: number) => Number.isInteger(n) && n >= 0 && n <= 2147483647;
        if (valid(raw.input_tokens)) usage.inputTokens = raw.input_tokens;
        if (valid(raw.output_tokens)) usage.outputTokens = raw.output_tokens;
        if (valid(raw.total_tokens)) usage.totalTokens = raw.total_tokens;
        const cached = raw.input_tokens_details?.cached_tokens;
        const reasoning = raw.output_tokens_details?.reasoning_tokens;
        if (valid(cached) && cached <= (usage.inputTokens ?? -1)) usage.cachedInputTokens = cached;
        else if (cached != null) unsupported = true;
        if (valid(reasoning) && reasoning <= (usage.outputTokens ?? -1)) usage.reasoningTokens = reasoning;
        if (raw.input_tokens_details?.cache_write_tokens) unsupported = true;
      }
      const safe = (v: string) => typeof v === 'string' && /^[\w.:-]{1,150}$/.test(v);
      request.capture({ ...(usage && { usage }), ...(safe(result.id) && { responseId: result.id }),
        ...(safe(result.model) && { actualModel: result.model }),
        unsupported: unsupported || (result.model != null && !safe(result.model)) });
      if (result.error) {
        request.diagnostic.provider(result.error);
        throw normalize(result.error, usage);
      }
      if (result.status === 'failed') throw new AIError('AI_PROVIDER_ERROR', usage);
      if (result.status === 'cancelled') throw new AIError('AI_CANCELLED', usage);
      if (result.output?.some(item => item.type === 'message' &&
        item.content.some(part => part.type === 'refusal'))) throw new AIError('AI_REFUSAL', usage);
      if (request.format && result.incomplete_details?.reason === 'max_output_tokens')
        throw new AIError('AI_OUTPUT_LIMIT', usage);
      if (result.status !== 'completed') throw new AIError('AI_INCOMPLETE_RESPONSE', usage);
      const toolCalls: ProviderToolCall[] = (result.output ?? []).filter((item: any) => item?.type === 'function_call')
        .map((item: any) => ({ callId: item.call_id, name: item.name, arguments: item.arguments }))
        .filter((item: ProviderToolCall) => /^[\w.-]{1,80}$/.test(item.callId) && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(item.name));
      const text = result.output_text?.trim() ?? '';
      if (!text && !toolCalls.length) throw new AIError('AI_EMPTY_RESPONSE', usage);
      return { text, ...(toolCalls.length && { toolCalls }), providerItems: result.output, ...(usage && { usage }) };
    } catch (error) {
      if(error instanceof AIError || request.diagnostic.stage==='provider_client')throw error;
      request.diagnostic.provider(error);
      throw normalize(error);
    }
  }
}
