import { z } from 'zod'
import { SessionExpired } from './auth'
import { apiRequest } from './api'

const messageSchema = z.object({
  id: z.uuid(), role: z.enum(['USER', 'ASSISTANT']),
  content: z.string(), status: z.enum(['PENDING', 'COMPLETED', 'FAILED', 'CANCELLED']),
  sequence: z.number().int().positive(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
});
const conversationSchema = z.object({
  id: z.uuid(), title: z.string().max(120), createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(), lastMessageAt: z.iso.datetime().nullable(),
});
const pageSchema = <T extends z.ZodType>(item: T) => z.object({
  items: z.array(item), total: z.number().int().nonnegative(),
  page: z.number().int().positive(), pageSize: z.number().int().positive(),
});
const statusSchema = z.object({
  enabled: z.boolean(), configured: z.boolean(), available: z.boolean(),
  reason: z.string().nullable(), consented: z.boolean(), consentAt: z.iso.datetime().nullable(),
  historyAvailable: z.boolean(), connectivityVerified: z.literal(false),
  messageLimit: z.number().int().positive(), outputTokenLimit: z.number().int().nonnegative(),
  remainingGenerations: z.number().int().nonnegative(),
});
const submissionSchema = z.object({
  requestId: z.uuid(), idempotent: z.boolean(),
  messages: z.tuple([messageSchema, messageSchema]),
  usage: z.object({
    inputTokens: z.number().int().nonnegative().nullable(),
    cachedInputTokens: z.number().int().nonnegative().nullable(),
    outputTokens: z.number().int().nonnegative().nullable(),
    totalTokens: z.number().int().nonnegative().nullable(),
  }),
  estimatedCostUsd: z.string().nullable(), durationMs: z.number().int().nonnegative().nullable(),
});
const safeErrors: Record<string, string> = {
  AI_CHAT_CONSENT_REQUIRED: 'Review and accept the privacy notice before sending a chat message.',
  AI_CHAT_GENERATION_IN_PROGRESS: 'A response is already being generated for this conversation.',
  AI_CHAT_REQUEST_CONFLICT: 'This submission ID was already used. Start a new message to continue.',
  AI_CHAT_REQUEST_FAILED: 'This request already finished. Submit a new message if you want to try again.',
  AI_CHAT_MINUTE_LIMIT: 'Chat request limit reached for this minute.',
  AI_CHAT_DAY_LIMIT: 'Chat request limit reached for today.',
  AI_DISABLED: 'AI chat is disabled. Your saved conversation history is still available.',
  AI_NOT_CONFIGURED: 'AI chat is not configured. Your saved conversation history is still available.',
  AI_INVALID_API_KEY: 'The AI provider configuration needs attention.',
  AI_INSUFFICIENT_QUOTA: 'The AI provider is out of quota. Try again later.',
  AI_RATE_LIMITED: 'The AI provider is busy. Try again later.',
  AI_TOKEN_LIMIT_EXCEEDED: 'Your AI token allowance has been reached for the current period. Check usage for the reset time, then try again.',
  AI_SPENDING_LIMIT_EXCEEDED: 'The AI spending limit was reached.',
  AI_PRICING_UNAVAILABLE: 'Required AI pricing is unavailable. Try again later.',
  AI_USAGE_UNRESOLVED: 'Earlier AI usage needs review before another request can be sent.',
  AI_CIRCUIT_OPEN: 'The AI provider is temporarily unavailable.',
  AI_PROVIDER_UNAVAILABLE: 'The AI provider is temporarily unavailable.',
  AI_ACCESS_DENIED: 'The configured AI project does not have provider access.',
  AI_TIMEOUT: 'The AI provider did not respond in time.',
  AI_NETWORK_ERROR: 'Could not reach the AI provider.',
  AI_PROVIDER_ERROR: 'The AI provider could not complete this request.',
  AI_EMPTY_RESPONSE: 'The AI provider returned an empty response.',
  AI_INCOMPLETE_RESPONSE: 'The AI provider returned an incomplete response.',
  AI_REFUSAL: 'The AI provider declined this request.',
  AI_OUTPUT_GUARDRAIL_REJECTED: 'The response failed a safety check and was not saved.',
  AI_CONTEXT_TOO_LARGE: 'This message exceeds the configured AI input budget.',
  AI_OUTPUT_LIMIT: 'This response exceeded the available output budget. Try a shorter question or ask for a summary.',
  AI_TRACKING_FAILED: 'Usage recording failed. Check chat history before trying again.',
  AI_DATABASE_SCHEMA: 'A database update is required before AI chat can run.',
  AI_CANCELLED: 'The AI response was cancelled.',
  CHAT_INVALID_MESSAGE: 'Check the message and try again. Do not include passwords, one-time codes, API keys, or sensitive identifiers.',
  CHAT_INVALID_REQUEST: 'Check the chat request and try again.',
};

export class ChatApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T extends z.ZodType>(
  path: string,
  schema: T,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<z.infer<T>> {
  let response: Response
  try {
    response = await apiRequest('/api/chat' + path, {
      method: options.method ?? 'GET',
      credentials: 'include',
      cache: 'no-store',
      ...(options.signal && { signal: options.signal }),
      ...(options.body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options.body),
      }),
    })
  } catch {
    throw new ChatApiError(0, 'CHAT_NETWORK_ERROR', 'Could not reach the chat service. Check your connection.')
  }
  if (response.status === 401) throw new SessionExpired()
  let body: unknown
  try { body = await response.json() } catch {
    throw new ChatApiError(response.status, 'CHAT_INVALID_RESPONSE', 'The chat service returned an invalid response.')
  }
  if (!response.ok) {
    const parsed = z.object({ code: z.string().optional() }).safeParse(body)
    const code = parsed.success ? parsed.data.code ?? 'CHAT_REQUEST_FAILED' : 'CHAT_REQUEST_FAILED'
    throw new ChatApiError(response.status, code,
      safeErrors[code] ?? 'The chat service could not complete the request.')
  }
  const parsed = z.object({ status: z.literal('success'), data: z.unknown() }).safeParse(body)
  if (!parsed.success) {
    throw new ChatApiError(response.status, 'CHAT_INVALID_RESPONSE', 'The chat service returned an invalid response.')
  }
  const data = schema.safeParse(parsed.data.data)
  if (!data.success) {
    throw new ChatApiError(response.status, 'CHAT_INVALID_RESPONSE', 'The chat service returned an invalid response.')
  }
  return data.data
}

export const chatApi = {
  searchMessages(search: string, options: { page?: number; pageSize?: number } = {}, signal?: AbortSignal) {
    const params = new URLSearchParams({ search }); if (options.page) params.set('page', String(options.page)); if (options.pageSize) params.set('pageSize', String(options.pageSize));
    return request('/search?' + params.toString(), z.object({ items:z.array(z.object({ conversationId:z.uuid(), conversationTitle:z.string(), messageId:z.uuid(), role:z.enum(['USER','ASSISTANT']), snippet:z.string(), createdAt:z.iso.datetime(), lastActivityAt:z.iso.datetime() })), total:z.number().int().nonnegative(), page:z.number().int().positive(), pageSize:z.number().int().positive() }), { signal });
  },
  async streamMessage(id: string, content: string, clientRequestId: string, onEvent: (event: unknown) => void, signal?: AbortSignal) {
    const response = await apiRequest('/api/chat/conversations/' + encodeURIComponent(id) + '/messages/stream', {
      method: 'POST', credentials: 'include', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, clientRequestId }), ...(signal && { signal }),
    });
    if (!response.ok || !response.body) throw new ChatApiError(response.status, 'CHAT_STREAM_FAILED', 'The chat stream could not be started.');
    const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
    const consume = (chunk: string) => {
      buffer += chunk.replace(/\r\n/g, '\n');
      const parts = buffer.split('\n\n'); buffer = parts.pop() ?? '';
      for (const part of parts) {
        const data = part.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (data) { try { onEvent(JSON.parse(data)); } catch { throw new ChatApiError(0, 'CHAT_INVALID_RESPONSE', 'The chat stream returned invalid data.'); } }
      }
    };
    while (true) { const next = await reader.read(); if (next.done) { consume(decoder.decode()); break; } consume(decoder.decode(next.value, { stream:true })); }
  },
  getStatus(signal?: AbortSignal) {
    return request('/status', statusSchema, { signal })
  },
  grantConsent(signal?: AbortSignal) {
    return request('/consent', z.object({ consented: z.literal(true), consentAt: z.iso.datetime() }), {
      method: 'POST', body: { accept: true }, signal,
    })
  },
  revokeConsent(signal?: AbortSignal) {
    return request('/consent', z.object({ consented: z.literal(false), consentAt: z.null() }), {
      method: 'DELETE', body: {}, signal,
    })
  },
  listConversations(options: { page?: number; pageSize?: number; search?: string }, signal?: AbortSignal) {
    const params = new URLSearchParams()
    if (options.page !== undefined) params.set('page', String(options.page))
    if (options.pageSize !== undefined) params.set('pageSize', String(options.pageSize))
    if (options.search) params.set('search', options.search)
    const query = params.toString()
    return request('/conversations' + (query ? '?' + query : ''),
      pageSchema(conversationSchema), { signal })
  },
  createConversation(title?: string, signal?: AbortSignal) {
    return request('/conversations', conversationSchema, {
      method: 'POST', body: title === undefined ? {} : { title }, signal,
    })
  },
  getConversation(id: string, signal?: AbortSignal) {
    return request('/conversations/' + encodeURIComponent(id), conversationSchema, { signal })
  },
  renameConversation(id: string, title: string, signal?: AbortSignal) {
    return request('/conversations/' + encodeURIComponent(id), conversationSchema, {
      method: 'PATCH', body: { title }, signal,
    })
  },
  deleteConversation(id: string, signal?: AbortSignal) {
    return request('/conversations/' + encodeURIComponent(id), z.object({ deleted: z.literal(true) }), {
      method: 'DELETE', body: {}, signal,
    })
  },
  getMessages(id: string, options: { page?: number; pageSize?: number }, signal?: AbortSignal) {
    const params = new URLSearchParams()
    if (options.page !== undefined) params.set('page', String(options.page))
    if (options.pageSize !== undefined) params.set('pageSize', String(options.pageSize))
    const query = params.toString()
    return request('/conversations/' + encodeURIComponent(id) + '/messages' + (query ? '?' + query : ''),
      pageSchema(messageSchema), { signal })
  },
  sendMessage(id: string, content: string, clientRequestId: string, signal?: AbortSignal) {
    return request('/conversations/' + encodeURIComponent(id) + '/messages', submissionSchema, {
      method: 'POST', body: { content, clientRequestId }, signal,
    })
  },
}
