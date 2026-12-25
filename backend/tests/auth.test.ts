import './guard.cjs';
﻿import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { config } from '../src/config/env';
import { signAccessToken } from '../src/services/access-token';
import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { loginRateLimiter, registrationRateLimiter } from '../src/middleware/auth-rate-limit';

const server = app.listen(0, '127.0.0.1');
const email = randomUUID() + '@example.com';
const password = '  ' + 'é'.repeat(34) + '  ';
const valid = {
  fullName: '  Test User  ', email: ' ' + email.toUpperCase() + ' ',
  mobile: ' 9876543210 ', password, confirmPassword: password, acceptTerms: true,
};
let base: string;

before(async () => {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  base = 'http://127.0.0.1:' + address.port + '/api';
});

beforeEach(async () => {
  await loginRateLimiter.resetKey('127.0.0.1');
  await registrationRateLimiter.resetKey('127.0.0.1');
});

after(async () => {
  server.close();
  try {
    await prisma.category.deleteMany({ where: { user: { email } } });
    await prisma.user.deleteMany({ where: { email } });
  } finally {
    await prisma.$disconnect();
  }
});

async function post(overrides: Partial<typeof valid> = {}) {
  const response = await fetch(base + '/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: config.frontendOrigin },
    body: JSON.stringify({ ...valid, ...overrides }),
  });
  const body = await response.json();
  assert.ok(!JSON.stringify(body).includes(password));
  return { status: response.status, body };
}

test('concurrent registration creates one normalized user and rejects duplicates', async () => {
  const start = Date.now();
  const responses = await Promise.all([post(), post({ email })]);
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
  const user = responses.find(r => r.status === 201)!.body.data.user;
  assert.deepEqual(Object.keys(user).sort(), ['createdAt', 'email', 'fullName', 'id', 'mobile']);
  assert.equal(user.email, email);
  assert.equal(user.fullName, 'Test User');
  assert.equal(user.mobile, '9876543210');
  const row = await prisma.user.findUniqueOrThrow({ where: { email } });
  assert.equal(row.id, user.id);
  assert.ok(row.termsAcceptedAt.getTime() >= start && row.termsAcceptedAt.getTime() <= Date.now());
  assert.equal(bcrypt.getRounds(row.passwordHash), 12);
  assert.ok(await bcrypt.compare(password, row.passwordHash));
  assert.equal((await post()).status, 409);
});

const invalid: [string, Partial<typeof valid>][] = [
  ['email', { email: 'bad' }],
  ['mobile', { mobile: '5123456789' }],
  ['mobile', { mobile: '987654321' }],
  ['fullName', { fullName: ' A ' }],
  ['confirmPassword', { confirmPassword: 'different' }],
  ['password', { password: 'short', confirmPassword: 'short' }],
  ['password', { password: password + 'a', confirmPassword: password + 'a' }],
  ['acceptTerms', { acceptTerms: false }],
];
for (const [index, [field, input]] of invalid.entries()) {
  test('reject invalid ' + field + ' case ' + index, async () => {
    const result = await post(input);
    assert.equal(result.status, 400);
    assert.ok(result.body.errors[field]?.length);
  });
}

test('missing fields are rejected', async () => {
  const response = await fetch(base + '/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: config.frontendOrigin }, body: '{}',
  });
  assert.equal(response.status, 400);
  assert.equal(Object.keys((await response.json()).errors).length, 6);
});

test('unexpected hashing failure returns a generic error', async t => {
  const logger = t.mock.method(console, 'error', () => {});
  t.mock.method(bcrypt, 'hash', async () => { throw new Error('private detail'); });
  const result = await post({ email: randomUUID() + '@example.com' });
  assert.equal(result.status, 500);
  assert.deepEqual(logger.mock.calls.map(call => call.arguments), [['Unexpected server error']]);
  assert.deepEqual(result.body, { status: 'error', message: 'Internal server error' });
});

test('only registration is limited after five attempts', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post({ email: '' })).status, 400);
  assert.equal((await post()).status, 429);
  for (const path of ['/health', '/health/database']) {
    assert.equal((await fetch(base + path)).status, 200);
  }
});


async function login(input: object) {
  return fetch(base + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: config.frontendOrigin },
    body: JSON.stringify(input),
  });
}

test('login normalizes email, preserves 72 password bytes and sets a signed cookie', async () => {
  const account = randomUUID() + '@example.com';
  try {
    const registered = await post({ email: account });
    assert.equal(registered.status, 201);
    const { id, fullName } = registered.body.data.user;
    const response = await login({ email: ' ' + account.toUpperCase() + ' ', password });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: 'success', message: 'Login successful', data: { user: { id, fullName, email: account } },
    });
    assert.equal(response.headers.get('access-control-allow-origin'), config.frontendOrigin);
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
    const cookie = response.headers.get('set-cookie') ?? '';
    const token = /^accessToken=([^;]+)/.exec(cookie)?.[1];
    assert.ok(token);
    const attributes = cookie.split('; ').slice(1);
    for (const flag of ['HttpOnly', 'SameSite=Lax', 'Max-Age=900', 'Path=/']) {
      assert.ok(attributes.includes(flag));
    }
    assert.equal(attributes.includes('Secure'), process.env.NODE_ENV === 'production');
    const session = 'accessToken=' + token;
    const current = await me(session);
    assert.equal(current.status, 200);
    assert.equal(current.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await current.json(), {
      status: 'success', data: { user: { id, fullName, email: account } },
    });
    const signedOut = await logout(session);
    assert.equal(signedOut.status, 200);
    assert.deepEqual(await signedOut.json(), { status: 'success', message: 'Logout successful' });
    const cleared = signedOut.headers.get('set-cookie') ?? '';
    assert.ok(cleared.startsWith('accessToken=;'));
    assert.ok(cleared.includes('Expires=Thu, 01 Jan 1970 00:00:00 GMT'));
    for (const flag of attributes.filter(a => !/^(Expires|Max-Age)=/.test(a))) {
      assert.ok(cleared.split('; ').includes(flag));
    }
    // Simulate the browser dropping the expired cookie, then replay a retained copy.
    assert.equal((await me()).status, 401);
    assert.equal((await logout()).status, 200);
    assert.equal((await me(session)).status, 200);

    const claims = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    assert.ok(typeof claims === 'object' && claims.exp && claims.iat);
    assert.equal(claims.sub, id);
    assert.equal(claims.exp - claims.iat, 900);
    assert.deepEqual(Object.keys(claims).sort(), [...config.jwtAudience ? ['aud'] : [], 'exp', 'iat', ...config.jwtIssuer ? ['iss'] : [], 'sub']);

    for (const input of [{ email: account, password: password.trim() }, { email: randomUUID() + '@example.com', password }]) {
      const failed = await login(input);
      assert.equal(failed.status, 401);
      assert.equal(failed.headers.has('set-cookie'), false);
      assert.deepEqual(await failed.json(), { status: 'error', message: 'Invalid email or password' });
    }
  } finally {
    await prisma.category.deleteMany({ where: { user: { email: account } } });
    await prisma.user.deleteMany({ where: { email: account } });
  }
});

test('login rejects invalid fields and limits only login', async () => {
  for (const input of [{ password }, { email }, { email: 'bad', password }, { email, password: '' }, { email, password: password + 'a' }]) {
    assert.equal((await login(input)).status, 400);
  }
  for (let i = 0; i < 5; i++) assert.equal((await login({})).status, 400);
  assert.equal((await login({ email, password })).status, 429);
  assert.equal((await post({ email: '' })).status, 400);
  assert.equal((await fetch(base + '/health')).status, 200);
});

test('comparison failures do not leak details or issue cookies', async t => {
  const logger = t.mock.method(console, 'error', () => {});
  t.mock.method(bcrypt, 'compare', async () => { throw new Error('private detail'); });
  const response = await login({ email: randomUUID() + '@example.com', password });
  assert.equal(response.status, 500);
  assert.deepEqual(logger.mock.calls.map(call => call.arguments), [['Unexpected server error']]);
  assert.equal(response.headers.has('set-cookie'), false);
  assert.deepEqual(await response.json(), { status: 'error', message: 'Internal server error' });
});

function me(cookie?: string) {
  return fetch(base + '/auth/me', { headers: cookie ? { Cookie: cookie } : {} });
}

function logout(cookie?: string) {
  return fetch(base + '/auth/logout', {
    method: 'POST',
    headers: {
      Origin: config.frontendOrigin, 'Content-Type': 'application/json',
      ...(cookie && { Cookie: cookie }),
    },
    body: '{}',
  });
}

test('rejects invalid tokens for a real test account', async t => {
  const account = randomUUID() + '@example.com';
  const registered = await post({ email: account });
  assert.equal(registered.status, 201);
  const id = registered.body.data.user.id;
  t.after(async () => {
    await prisma.category.deleteMany({ where: { userId: id } });
    await prisma.user.delete({ where: { id } });
  });
  const validToken = signAccessToken(id);
  assert.equal((await me('accessToken=' + validToken)).status, 200);
  const payload = jwt.decode(validToken) as jwt.JwtPayload;
  const { exp, ...withoutExpiration } = payload;
  const sign = (data: object) => jwt.sign(data, config.jwtSecret);
  const tokens = [
    jwt.sign(payload, randomUUID(), { algorithm: 'HS256' }),
    'broken', validToken + 'x', sign({ ...payload, exp: 1 }),
    sign(withoutExpiration), sign({ ...payload, sub: 'invalid' }),
    sign({ ...payload, sub: undefined }),
    jwt.sign(payload, config.jwtSecret, { algorithm: 'HS384' }),
  ];
  if (config.jwtIssuer) tokens.push(sign({ ...payload, iss: config.jwtIssuer + '-wrong' }));
  if (config.jwtAudience) tokens.push(sign({ ...payload, aud: config.jwtAudience + '-wrong' }));
  assert.equal((await me()).status, 401);
  for (const token of tokens) {
    const response = await me('accessToken=' + token);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { status: 'error', message: 'Authentication required' });
  }
});

test('a signed subject without a user row is unauthorized', async () => {
  assert.equal((await me('accessToken=' + signAccessToken(randomUUID()))).status, 401);
});

test('logout clears expired, malformed and missing cookies', async () => {
  const expired = jwt.sign({ sub: randomUUID(), exp: 1 }, config.jwtSecret);
  for (const cookie of ['accessToken=' + expired, 'accessToken=broken', undefined]) {
    const response = await logout(cookie);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('set-cookie')?.startsWith('accessToken=;'));
  }
});

test('rejects forged writes before login, logout or registration', async () => {
  for (const route of ['login', 'logout', 'register']) {
    for (const origin of ['', 'null', 'https://untrusted.example', config.frontendOrigin]) {
      const trusted = origin === config.frontendOrigin;
      const response = await fetch(base + '/auth/' + route, {
        method: 'POST', body: '{}',
        headers: {
          ...(origin && { Origin: origin }),
          'Content-Type': trusted ? 'text/plain' : 'application/json',
        },
      });
      assert.equal(response.status, trusted ? 415 : 403);
      assert.equal(response.headers.has('set-cookie'), false);
    }
  }
  const preflight = await fetch(base + '/auth/logout', {
    method: 'OPTIONS',
    headers: {
      Origin: config.frontendOrigin, 'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), config.frontendOrigin);
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
});

test('untrusted sites receive no credentialed CORS grant', async () => {
  for (const method of ['OPTIONS', 'GET']) {
    const response = await fetch(base + '/auth/me', {
      method, headers: { Origin: config.frontendOrigin + '.invalid' },
    });
    assert.equal(response.headers.has('access-control-allow-origin'), false);
  }
});

test('malformed JSON cannot leak request contents or set cookies', async () => {
  const response = await fetch(base + '/auth/login', {
    method: 'POST', headers: { Origin: config.frontendOrigin, 'Content-Type': 'application/json' },
    body: '{"password":"private fixture"',
  });
  assert.equal(response.status, 400);
  assert.equal(response.headers.has('set-cookie'), false);
  assert.deepEqual(await response.json(), { status: 'error', message: 'Request failed' });
});

test('the same token stops authenticating when its user is deleted', async () => {
  const account = randomUUID() + '@example.com';
  const result = await post({ email: account });
  assert.equal(result.status, 201);
  const id = result.body.data.user.id;
  const cookie = 'accessToken=' + signAccessToken(id);
  assert.equal((await me(cookie)).status, 200);
  await prisma.category.deleteMany({ where: { userId: id } });
  await prisma.user.delete({ where: { id } });
  assert.equal((await me(cookie)).status, 401);
});
