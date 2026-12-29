import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config/env';
import { authenticate } from '../middleware/authenticate';
import { PublicApiError } from '../middleware/error-handler';
import { AIError, type AIErrorCode } from '../services/ai/errors';
import {
  chatStatus, createConversation, deleteConversation, getConversation, getMessages,
  listConversations, renameConversation, sendMessage, setChatConsent,
  searchChatMessages,
} from '../services/chat/chat.service';
import { MAX_INPUT_CHARS } from '../services/ai/limits';
import { ChatSseWriter } from '../services/chat/sse';

const router = Router();
const empty = z.strictObject({});
const uuid = z.uuid().toLowerCase();
const messageLimit = Math.min(config.chatMessageMaxLength, MAX_INPUT_CHARS);

const statusCodes: Partial<Record<AIErrorCode, number>> = {
  AI_CHAT_MINUTE_LIMIT: 429,
  AI_CHAT_DAY_LIMIT: 429,
  AI_CHAT_CONSENT_REQUIRED: 403,
  AI_CHAT_GENERATION_IN_PROGRESS: 409,
  AI_CHAT_REQUEST_CONFLICT: 409,
  AI_CHAT_REQUEST_FAILED: 409,
  AI_INVALID_REQUEST: 400,
  AI_DISABLED: 503,
  AI_NOT_CONFIGURED: 503,
  AI_INVALID_API_KEY: 503,
  AI_INSUFFICIENT_QUOTA: 503,
  AI_RATE_LIMITED: 429,
  AI_TOKEN_LIMIT_EXCEEDED: 429,
  AI_SPENDING_LIMIT_EXCEEDED: 429,
  AI_PRICING_UNAVAILABLE: 503,
  AI_USAGE_UNRESOLVED: 409,
  AI_CIRCUIT_OPEN: 503,
  AI_PROVIDER_UNAVAILABLE: 503,
  AI_ACCESS_DENIED: 502,
  AI_TIMEOUT: 504,
  AI_NETWORK_ERROR: 502,
  AI_PROVIDER_ERROR: 502,
  AI_EMPTY_RESPONSE: 502,
  AI_INCOMPLETE_RESPONSE: 502,
  AI_REFUSAL: 422,
  AI_OUTPUT_GUARDRAIL_REJECTED: 422,
  AI_CONTEXT_TOO_LARGE: 422,
  AI_OUTPUT_LIMIT: 422,
  AI_TRACKING_FAILED: 503,
  AI_DATABASE_SCHEMA: 503,
  AI_CANCELLED: 408,
  AI_INTERNAL_ERROR: 500,
};

function throwSafeError(error: unknown): never {
  if (error instanceof AIError) {
    throw new PublicApiError(
      statusCodes[error.code] ?? 502, error.code, error.message,
    );
  }
  if (error instanceof PublicApiError) throw error;
  if (typeof error === 'object' && error !== null && 'statusCode' in error
      && typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500) {
    throw error;
  }
  console.error(JSON.stringify({ event: 'chat_api_failure', errorCode: 'AI_INTERNAL_ERROR' }));
  throw new PublicApiError(500, 'AI_INTERNAL_ERROR', 'The chat request could not be completed.');
}

function parse<T>(schema: z.ZodType<T>, input: unknown, code: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new PublicApiError(400, code, 'Check the chat request and try again.');
  return result.data;
}

const page = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  search: z.string().trim().min(1).max(120).optional(),
});
const messagePage = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
const createBody = z.strictObject({ title: z.string().max(120).optional() });
const renameBody = z.strictObject({ title: z.string().max(120) });
const consentBody = z.strictObject({ accept: z.literal(true) });
const sendBody = z.strictObject({
  clientRequestId: uuid,
  content: z.string().max(messageLimit).refine(value => value.trim().length > 0),
});

router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
  res.set('Access-Control-Expose-Headers', 'Retry-After');
  next();
}, authenticate);

router.get('/status', async (req, res) => {
  if (!empty.safeParse(req.query).success) throw new PublicApiError(400, 'CHAT_INVALID_REQUEST', 'No query parameters expected.');
  try {
    res.json({ status: 'success', data: await chatStatus(req.userId!) });
  } catch (error) {
    throwSafeError(error);
  }
});

router.post('/consent', async (req, res) => {
  if (Object.keys(req.query).length) throw new PublicApiError(400, 'CHAT_INVALID_REQUEST', 'Send only a JSON request body.');
  const body = parse(consentBody, req.body, 'CHAT_INVALID_REQUEST');
  try {
    res.json({ status: 'success', data: await setChatConsent(req.userId!, body.accept) });
  } catch (error) {
    throwSafeError(error);
  }
});

router.delete('/consent', async (req, res) => {
  if (!empty.safeParse(req.query).success || !empty.safeParse(req.body ?? {}).success) {
    throw new PublicApiError(400, 'CHAT_INVALID_REQUEST', 'No parameters expected.');
  }
  try {
    res.json({ status: 'success', data: await setChatConsent(req.userId!, false) });
  } catch (error) {
    throwSafeError(error);
  }
});

router.post('/conversations', async (req, res) => {
  if (Object.keys(req.query).length) throw new PublicApiError(400, 'CHAT_INVALID_REQUEST', 'Send only a JSON request body.');
  const body = parse(createBody, req.body ?? {}, 'CHAT_INVALID_REQUEST');
  try {
    res.status(201).json({ status: 'success', data: await createConversation(req.userId!, body.title) });
  } catch (error) {
    throwSafeError(error);
  }
});

router.get('/conversations', async (req, res) => {
  const query = parse(page, req.query, 'CHAT_INVALID_REQUEST');
  try {
    const { search, ...pagination } = query;
    res.json({ status: 'success', data: await listConversations(req.userId!, pagination, search) });
  } catch (error) {
    throwSafeError(error);
  }
});

router.get('/search', async (req, res) => {
  const query = parse(page.extend({ search:z.string().trim().min(1).max(120) }), req.query, 'CHAT_INVALID_REQUEST');
  try { res.json({ status:'success', data: await searchChatMessages(req.userId!, query.search, query) }); }
  catch (error) { throwSafeError(error); }
});

router.get('/conversations/:id/messages', async (req, res) => {
  const conversationId = parse(uuid, req.params.id, 'CHAT_INVALID_REQUEST');
  const query = parse(messagePage, req.query, 'CHAT_INVALID_REQUEST');
  try {
    res.json({ status: 'success', data: await getMessages(req.userId!, conversationId, query) });
  } catch (error) {
    throwSafeError(error);
  }
});

router.post('/conversations/:id/messages', async (req, res) => {
  const conversationId = parse(uuid, req.params.id, 'CHAT_INVALID_REQUEST');
  if (Object.keys(req.query).length) throw new PublicApiError(400, 'CHAT_INVALID_REQUEST', 'Send only a JSON request body.');
  const body = parse(sendBody, req.body, 'CHAT_INVALID_MESSAGE');
  const controller = new AbortController();
  const abort = () => { if (!res.writableEnded) controller.abort(); };
  res.once('close', abort);
  try {
    const data = await sendMessage(
      req.userId!, conversationId, body.clientRequestId, body.content, controller.signal,
    );
    if (!res.destroyed) res.status(data.idempotent ? 200 : 201).json({ status: 'success', data });
  } catch (error) {
    if (!res.destroyed) throwSafeError(error);
  } finally {
    res.off('close', abort);
  }
});

router.post('/conversations/:id/messages/stream', async (req, res) => {
  const conversationId = parse(uuid, req.params.id, 'CHAT_INVALID_REQUEST');
  const body = parse(sendBody, req.body, 'CHAT_INVALID_MESSAGE');
  const writer = new ChatSseWriter(res, body.clientRequestId);
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once('close', abort);
  try {
    writer.write('started');
    writer.write('context_ready');
    const data = await sendMessage(req.userId!, conversationId, body.clientRequestId, body.content, controller.signal);
    if (!writer.ended) {
      writer.write('validating');
      writer.write('message_delta', { text: data.messages[1]?.content ?? '' });
      writer.write('usage', data.usage);
      writer.write('completed', { data });
    }
  } catch (error) {
    if (!writer.ended) writer.write(controller.signal.aborted ? 'cancelled' : 'error', { code: error instanceof AIError ? error.code : 'AI_INTERNAL_ERROR' });
  } finally {
    res.off('close', abort);
    if (!res.writableEnded) res.end();
  }
});

router.get('/conversations/:id', async (req, res) => {
  const conversationId = parse(uuid, req.params.id, 'CHAT_INVALID_REQUEST');
  if (!empty.safeParse(req.query).success) throw new PublicApiError(400, 'CHAT_INVALID_REQUEST', 'No query parameters expected.');
  try {
    res.json({ status: 'success', data: await getConversation(req.userId!, conversationId) });
  } catch (error) {
    throwSafeError(error);
  }
});

router.patch('/conversations/:id', async (req, res) => {
  const conversationId = parse(uuid, req.params.id, 'CHAT_INVALID_REQUEST');
  if (Object.keys(req.query).length) throw new PublicApiError(400, 'CHAT_INVALID_REQUEST', 'Send only a JSON request body.');
  const body = parse(renameBody, req.body, 'CHAT_INVALID_REQUEST');
  try {
    res.json({ status: 'success', data: await renameConversation(req.userId!, conversationId, body.title) });
  } catch (error) {
    throwSafeError(error);
  }
});

router.delete('/conversations/:id', async (req, res) => {
  const conversationId = parse(uuid, req.params.id, 'CHAT_INVALID_REQUEST');
  if (!empty.safeParse(req.query).success || !empty.safeParse(req.body ?? {}).success) {
    throw new PublicApiError(400, 'CHAT_INVALID_REQUEST', 'No parameters expected.');
  }
  try {
    await deleteConversation(req.userId!, conversationId);
    res.json({ status: 'success', data: { deleted: true } });
  } catch (error) {
    throwSafeError(error);
  }
});

export default router;
