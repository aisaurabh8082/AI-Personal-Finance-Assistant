import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import bcrypt from 'bcrypt';
import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { registrationRateLimiter } from '../src/middleware/auth-rate-limit';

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
  await registrationRateLimiter.resetKey('127.0.0.1');
});

after(async () => {
  server.close();
  try {
    await prisma.user.deleteMany({ where: { email } });
  } finally {
    await prisma.$disconnect();
  }
});

async function post(overrides: Partial<typeof valid> = {}) {
  const response = await fetch(base + '/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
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
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(response.status, 400);
  assert.equal(Object.keys((await response.json()).errors).length, 6);
});

test('unexpected hashing failure returns a generic error', async t => {
  t.mock.method(bcrypt, 'hash', async () => { throw new Error('private detail'); });
  const result = await post({ email: randomUUID() + '@example.com' });
  assert.equal(result.status, 500);
  assert.deepEqual(result.body, { status: 'error', message: 'Internal server error' });
});

test('only registration is limited after five attempts', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post({ email: '' })).status, 400);
  assert.equal((await post()).status, 429);
  for (const path of ['/health', '/health/database']) {
    assert.equal((await fetch(base + path)).status, 200);
  }
});

