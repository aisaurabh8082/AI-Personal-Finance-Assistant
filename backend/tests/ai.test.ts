import './guard.cjs';
import { randomUUID } from 'node:crypto';
import { APIConnectionError, APIConnectionTimeoutError } from 'openai';
import request from 'supertest';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import app from '../src/app';
import { config, readOpenAIConfig } from '../src/config/env';
import { signAccessToken } from '../src/services/access-token';

const { create, init } = vi.hoisted(() => ({ create: vi.fn(), init: vi.fn() }));
vi.mock('openai', async importOriginal => ({
  ...await importOriginal<typeof import('openai')>(),
  default: class {
    constructor(options: unknown) { init(options); }
    responses = { create };
  },
}));

const secret = 'fake-secret-only';
const env = { OPENAI_ENABLED: 'true', OPENAI_API_KEY: secret, OPENAI_MODEL: 'mock' };
const path = '/api/ai/test-connection';
const original = config.openai;
let headers: { Cookie: string; Origin: string };
const post = (body = {}) => request(app).post(path).set(headers).send(body);
const status = () => request(app).get('/api/ai/status').set(headers);

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development');
  headers = { Cookie: 'accessToken=' + signAccessToken(randomUUID()), Origin: config.frontendOrigin };
  config.openai = readOpenAIConfig(env);
  create.mockReset();
});
afterEach(() => {
  config.openai = original;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test('status is local and safe', async () => {
  const res = await status().expect(200);
  expect(res.body).toEqual({ status: 'success', data: { enabled: true, configured: true } });
  expect(init).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});

test('disabled by default and invalid settings fail closed', async () => {
  config.openai = readOpenAIConfig({});
  expect((await post().expect(503)).body.code).toBe('AI_DISABLED');
  for (const field of ['OPENAI_API_KEY', 'OPENAI_MODEL', 'OPENAI_TIMEOUT_MS']) {
    config.openai = readOpenAIConfig({ ...env, [field]: '' });
    expect((await status()).body.data).toEqual({ enabled: true, configured: false });
    expect((await post().set('Cookie', 'accessToken=' + signAccessToken(randomUUID())).expect(503)).body.code)
      .toBe('AI_NOT_CONFIGURED');
  }
  expect(create).not.toHaveBeenCalled();
});

test('requires authentication, origin, JSON, development and no overrides', async () => {
  await request(app).get('/api/ai/status').expect(401);
  await request(app).post(path).set('Origin', headers.Origin).send({}).expect(401);
  await post().set('Origin', 'https://other.example').expect(403);
  await request(app).post(path).set(headers).send('test').expect(415);
  await post({ prompt: 'anything' }).expect(400);
  await post().query({ model: 'other' }).expect(400);
  for (const mode of ['production', 'test', undefined]) {
    vi.stubEnv('NODE_ENV', mode);
    await post().expect(403);
  }
  expect(create).not.toHaveBeenCalled();
});

test('fixed request, usage, client reuse and local limit', async () => {
  create.mockResolvedValue({ status: 'completed', output_text: ' CONNECTED\n',
    usage: { input_tokens: 10, output_tokens: 1, total_tokens: 11 }, private: secret });
  const res = await post().expect(200);
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({ model: 'mock', input: 'Reply with the single word CONNECTED.',
    max_output_tokens: 100, store: false });
  expect(res.body.data).toEqual({ connected: true, model: 'mock', text: 'CONNECTED',
    inputTokens: 10, outputTokens: 1, totalTokens: 11, responseTimeMs: expect.any(Number) });
  expect(res.text).not.toContain(secret);
  await post().expect(200);
  await post().expect(200);
  expect((await post().expect(429)).body.code).toBe('AI_TEST_LIMIT');
  expect(create).toHaveBeenCalledTimes(3);
  expect(init).toHaveBeenCalledTimes(1);
  expect(init).toHaveBeenCalledWith(expect.objectContaining({ timeout: 30000, maxRetries: 0, logLevel: 'off' }));
});

test.each([
  [{ status: 401 }, 502, 'OPENAI_INVALID_KEY'],
  [{ status: 429, code: 'insufficient_quota' }, 503, 'OPENAI_QUOTA'],
  [{ status: 429 }, 429, 'OPENAI_RATE_LIMIT'],
  [{ status: 404 }, 502, 'OPENAI_MODEL_UNAVAILABLE'],
  [new APIConnectionTimeoutError(), 504, 'OPENAI_TIMEOUT'],
  [new APIConnectionError({}), 502, 'OPENAI_NETWORK'],
  [new Error(), 502, 'OPENAI_ERROR'],
] as const)('sanitizes %o', async (error, http, code) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  create.mockRejectedValue(Object.assign(error, { message: secret, stack: secret }));
  const res = await post().expect(http);
  expect(res.body.code).toBe(code);
  expect(res.text).not.toContain(secret);
  expect(log).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
  const diagnostic=JSON.parse(log.mock.calls[0]![0]);
  expect(diagnostic).toMatchObject({event:'ai_failure',stage:'provider_request',
    requestId:expect.any(String),errorCode:expect.stringMatching(/^AI_/),durationMs:expect.any(Number)});
  expect(Object.keys(diagnostic).sort()).toEqual(['event','requestId','stage','model','outputLimit',
    'providerRequestId','httpStatus','providerCode','errorType','databaseCode','errorCode','message','durationMs'].sort());
});

test.each([
  ['incomplete', 'CONNECTED', 'OPENAI_INCOMPLETE'],
  ['completed', ' ', 'OPENAI_INVALID_RESPONSE'],
  ['completed', secret, 'OPENAI_INVALID_RESPONSE'],
])('rejects invalid output %s %s', async (state, text, code) => {
  create.mockResolvedValue({ status: state, output_text: text });
  const res = await post().expect(502);
  expect(res.body.code).toBe(code);
  expect(res.text).not.toContain(secret);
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
