import './guard.cjs';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { config, readOpenAIConfig } from '../src/config/env';
import { generateText } from '../src/services/ai/ai.service';
import { OpenAIProvider } from '../src/services/ai/openai-provider';
import { AIError } from '../src/services/ai/errors';

const { create, init } = vi.hoisted(() => ({ create: vi.fn(), init: vi.fn() }));
vi.mock('openai', async importOriginal => ({
  ...await importOriginal<typeof import('openai')>(),
  default: class {
    constructor(options: unknown) { init(options); }
    responses = { create };
  },
}));

const original = config.openai;
const env = {
  OPENAI_ENABLED: 'true', OPENAI_API_KEY: 'test-secret', OPENAI_MODEL: 'test-model',
  OPENAI_MAX_RETRIES: '1', OPENAI_TIMEOUT_MS: '1234',
};
const request = { userId: randomUUID(), feature: 'test', input: 'private input', instructions: 'private instructions' };
const success = { status: 'completed', output_text: ' private output ' };
const usage = { input_tokens: 11, output_tokens: 2, total_tokens: 13 };
const logs: string[] = [];

beforeEach(() => {
  config.openai = readOpenAIConfig(env);
  logs.length = 0;
  vi.spyOn(console, 'info').mockImplementation(line => { logs.push(line); });
  create.mockReset();
});
afterEach(() => {
  config.openai = original;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('passes supported fields and signal, normalizes usage and logs only metadata', async () => {
  const requestId = randomUUID();
  const { signal } = new AbortController();
  create.mockResolvedValue({ ...success, usage });
  const result = await generateText({ ...request, requestId, maxOutputTokens: 40 }, signal);
  expect(init).toHaveBeenCalledWith(expect.objectContaining({ maxRetries: 0, timeout: 1234 }));
  expect(create).toHaveBeenCalledWith({
    instructions: request.instructions, input: request.input, model: 'test-model',
    max_output_tokens: 40, store: false,
  }, { signal });
  expect(result).toEqual({
    requestId, provider: 'openai', model: 'test-model', status: 'completed',
    text: 'private output', usage: { inputTokens: 11, outputTokens: 2, totalTokens: 13 },
    durationMs: expect.any(Number),
  });
  expect(result.durationMs).toBeGreaterThanOrEqual(0);
  expect(JSON.parse(logs[0]!)).toMatchObject({ requestId, feature: 'test', usage: result.usage,
    durationMs: result.durationMs, status: 'completed', startedAt: expect.any(String) });
  expect(logs.join()).not.toMatch(/private|test-secret/);
});

test('missing usage stays absent and generated IDs differ', async () => {
  create.mockResolvedValue(success);
  const first = await generateText(request);
  expect(first.usage).toBeUndefined();
  expect(first.requestId).not.toEqual((await generateText(request)).requestId);
});

test.each([
  { input: ' ' }, { input: 'a'.repeat(32001) }, { instructions: 'a'.repeat(8001) },
  { feature: 'unsafe value' }, { requestId: 'unsafe' }, { model: 'override' },
  { maxOutputTokens: 101 }, { maxOutputTokens: 0 }, { maxOutputTokens: 1.5 },
])('rejects invalid parameters before the SDK call %#', async override => {
  await expect(generateText({ ...request, ...override })).rejects.toMatchObject({ code: 'AI_INVALID_REQUEST' });
  expect(create).not.toHaveBeenCalled();
});

test.each([
  [{ status: 'failed' }, 'AI_PROVIDER_ERROR'],
  [{ status: 'incomplete', output_text: 'partial' }, 'AI_INCOMPLETE_RESPONSE'],
  [{ status: 'completed', output_text: ' ' }, 'AI_EMPTY_RESPONSE'],
  [{ ...success, output: [{ type: 'message', content: [{ type: 'refusal' }] }] }, 'AI_REFUSAL'],
])('handles provider response %# without returning partial text', async (response, code) => {
  create.mockResolvedValue({ ...response, usage });
  await expect(generateText(request)).rejects.toMatchObject({ code });
  expect(JSON.parse(logs[0]!)).toMatchObject({ status: 'failed', errorCode: code, usage: { totalTokens: 13 } });
  expect(create).toHaveBeenCalledTimes(1);
});

test.each([
  [{ status: 401 }, 'AI_INVALID_API_KEY'],
  [{ status: 429, code: 'insufficient_quota' }, 'AI_INSUFFICIENT_QUOTA'],
  [{ status: 400 }, 'AI_INVALID_REQUEST'],
  [{ status: 404 }, 'AI_MODEL_UNAVAILABLE'],
  [{ status: 400, code: 'unsupported_model' }, 'AI_MODEL_UNAVAILABLE'],
  [{ status: 418 }, 'AI_PROVIDER_ERROR'],
])('never retries permanent failures %#', async (error, code) => {
  create.mockRejectedValue({ ...error, message: 'test-secret', stack: 'private' });
  await expect(generateText(request)).rejects.toMatchObject({ code });
  expect(create).toHaveBeenCalledTimes(1);
  expect(logs.join()).not.toMatch(/private|test-secret/);
});

test('retries a transient provider failure within one logical request', async () => {
  vi.useFakeTimers();
  const mock = vi.spyOn(OpenAIProvider.prototype, 'generate')
    .mockRejectedValueOnce(new AIError('AI_NETWORK_ERROR', undefined, true))
    .mockResolvedValueOnce({ text: 'ok' });
  const pending = generateText(request);
  await vi.advanceTimersByTimeAsync(500);
  await expect(pending).resolves.toMatchObject({ text: 'ok', durationMs: 500 });
  expect(mock).toHaveBeenCalledTimes(2);
  expect(logs).toHaveLength(1);
  expect(JSON.parse(logs[0]!)).toMatchObject({ attempts: 2 });
});

test('bounds rate-limit retries', async () => {
  vi.useFakeTimers();
  create.mockRejectedValue({ status: 429 });
  const check = expect(generateText(request)).rejects.toMatchObject({ code: 'AI_RATE_LIMITED' });
  await vi.runAllTimersAsync();
  await check;
  expect(create).toHaveBeenCalledTimes(2);
});

test('pre-cancelled requests skip the provider', async () => {
  await expect(generateText(request, AbortSignal.abort())).rejects.toMatchObject({ code: 'AI_CANCELLED' });
  expect(create).not.toHaveBeenCalled();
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
