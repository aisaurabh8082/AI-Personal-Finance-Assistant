import './guard.cjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { signAccessToken } from '../src/services/access-token';
import { currentMonth, monthWindow } from '../src/utils/month';
import { dashboardFixture } from './dashboard-fixture';
import jwt from 'jsonwebtoken';
import { config } from '../src/config/env';

const server = app.listen(0, '127.0.0.1');
let url: string;
before(async () => {
  if (!server.listening) await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  url = 'http://127.0.0.1:' + address.port + '/api/dashboard';
});
after(async () => {
  server.close();
  await prisma.$disconnect();
});

async function account() {
  const user = await prisma.user.create({ data: {
    fullName: 'Dashboard Test', email: randomUUID() + '@example.test', mobile: '9876543210',
    passwordHash: 'unused', termsAcceptedAt: new Date(),
  } });
  return user.id;
}

async function read(userId: string, query = '', status = 200) {
  const response = await fetch(url + query, {
    headers: userId ? { Cookie: 'accessToken=' + signAccessToken(userId) } : {},
  });
  assert.equal(response.status, status, query);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.status, status === 200 ? 'success' : 'error');
  return body.data;
}

test('Kolkata midnight and UTC month boundaries handle leap years', () => {
  assert.equal(currentMonth(new Date('2024-12-31T18:29:59Z')), '2024-12');
  assert.equal(currentMonth(new Date('2024-12-31T18:30:00Z')), '2025-01');
  for (const [month, days] of [['2023-02', 28], ['2024-02', 29]] as const) {
    const { start, end } = monthWindow(month);
    assert.equal(end.getTime() - start.getTime(), days * 86400000);
  }
  assert.equal(monthWindow('2024-12').end.toISOString(), '2025-01-01T00:00:00.000Z');
});

test('requires a live account and rejects unknown, repeated, invalid and future parameters', async () => {
  await read('', '', 401);
  await read(randomUUID(), '', 401);
  const id = await account();
  for (const query of ['month=', 'month=2024-2', 'month=0000-01', 'month=2024-00', 'month=2024-13',
    'month=9999-12', 'month=2024-01&month=2024-02', 'userId=' + randomUUID(), 'extra=1']) {
    await read(id, '?' + query, 400);
  }
});

test('empty account defaults to the current month and returns six zero buckets', async () => {
  const result = await read(await account());
  assert.equal(result.month, currentMonth());
  assert.equal(result.budget.overallBudget, null);
  assert.deepEqual(result.budget.alerts, []);
  assert.deepEqual(result.summary, {
    totalBalance: '0.00', monthlyIncome: '0.00', openingBalance: '0.00', closingBalance: '0.00', monthlyExpenses: '0.00', netSavings: '0.00', savingsRate: null,
  });
  assert.deepEqual(result.cashFlow, monthWindow(result.month).months.map(month => ({
    month, income: '0.00', expenses: '0.00',
  })));
  assert.deepEqual(result.spendingBreakdown, []);
  assert.deepEqual(result.recentTransactions, []);
});

test('scopes every section, includes archived spending and separates balance from calendar totals', async () => {
  const id = await account();
  const other = await account();
  async function category(userId: string, name: string, type: 'INCOME' | 'EXPENSE', isArchived = false) {
    return prisma.category.create({ data: { userId, name, type, isArchived, icon: 'tag', color: '#123456' } });
  }
  const pay = await category(id, 'Salary', 'INCOME');
  const rent = await category(id, 'Rent', 'EXPENSE', true);
  const food = await category(id, 'Food', 'EXPENSE');
  const hidden = await category(other, 'Private', 'EXPENSE');
  function entry(c: typeof pay, date: string, amount: string) {
    return { userId: c.userId, categoryId: c.id, type: c.type, amount, description: date,
      transactionDate: new Date(date), notes: 'private' };
  }
  await prisma.transaction.createMany({ data: [
    entry(hidden, '2024-02-29', '99999.99'), entry(pay, '2023-08-31', '1.00'),
    entry(pay, '2023-09-01', '0.10'), entry(food, '2024-01-31', '5.00'),
    entry(pay, '2024-02-01', '30.00'), entry(rent, '2024-02-02', '39.99'),
    entry(food, '2024-02-03', '10.00'), entry(food, '2024-02-04', '10.00'),
    entry(rent, '2024-02-05', '0.01'), entry(rent, '2024-02-29', '0.01'),
    entry(pay, '2024-03-01', '0.20'),
  ] });
  const result = await read(id, '?month=2024-02');
  assert.deepEqual(result.summary, {
    totalBalance: '-33.71', monthlyIncome: '30.00', openingBalance: '-3.90', closingBalance: '-33.91', monthlyExpenses: '60.01',
    netSavings: '-30.01', savingsRate: '-100.03',
  });
  assert.deepEqual(result.cashFlow, [
    { month: '2023-09', income: '0.10', expenses: '0.00' },
    { month: '2023-10', income: '0.00', expenses: '0.00' },
    { month: '2023-11', income: '0.00', expenses: '0.00' },
    { month: '2023-12', income: '0.00', expenses: '0.00' },
    { month: '2024-01', income: '0.00', expenses: '5.00' },
    { month: '2024-02', income: '30.00', expenses: '60.01' },
  ]);
  const info = ({ id, name, icon, color }: typeof pay) => ({ id, name, icon, color });
  assert.deepEqual(result.spendingBreakdown, [
    { category: info(rent), amount: '40.01', percentage: '66.67' },
    { category: info(food), amount: '20.00', percentage: '33.33' },
  ]);
  assert.deepEqual(result.recentTransactions.map((row: { transactionDate: string }) => row.transactionDate),
    ['2024-02-29', '2024-02-05', '2024-02-04', '2024-02-03', '2024-02-02']);
  const first = result.recentTransactions[0];
  assert.deepEqual(first, { id: first.id, category: info(rent), description: '2024-02-29',
    transactionDate: '2024-02-29', amount: '0.01', type: 'EXPENSE' });
  assert.equal((await read(id, '?month=2024-01')).summary.savingsRate, null);
  assert.equal((await read(id, '?month=2024-03')).summary.savingsRate, '100.00');
});

test('November and December totals, timestamp ties and two isolated accounts', async () => {
  const id = await account();
  const { otherId, december } = await dashboardFixture(prisma, id);
  const [nov, dec, other] = await Promise.all([
    read(id, '?month=2026-11'), read(id, '?month=2026-12'), read(otherId, '?month=2026-12'),
  ]);
  assert.deepEqual(nov.summary, {
    totalBalance: '170000.00', monthlyIncome: '110000.00', openingBalance: '0.00', closingBalance: '85000.00', monthlyExpenses: '25000.00',
    netSavings: '85000.00', savingsRate: '77.27',
  });
  assert.deepEqual(dec.summary, {
    totalBalance: '170000.00', monthlyIncome: '120000.00', openingBalance: '85000.00', closingBalance: '170000.00', monthlyExpenses: '35000.00',
    netSavings: '85000.00', savingsRate: '70.83',
  });
  assert.equal(dec.budget.overallBudget, null);
  assert.equal(dec.budget.totalExpenses, dec.summary.monthlyExpenses);
  assert.deepEqual(dec.cashFlow.slice(-2), [
    { month: '2026-11', income: '110000.00', expenses: '25000.00' },
    { month: '2026-12', income: '120000.00', expenses: '35000.00' },
  ]);
  assert.deepEqual(dec.spendingBreakdown.map((item: { percentage: string }) => item.percentage),
    ['42.86', '28.57', '14.29', '14.29']);
  assert.deepEqual(dec.recentTransactions.map((row: { id: string }) => row.id),
    [...december.slice(1).map(row => row.id).sort().reverse(), december[0]!.id]);
  assert.equal(other.summary.totalBalance, '999999999999.99');
  assert.equal(other.recentTransactions.length, 1);
  assert.deepEqual(other.spendingBreakdown, []);
  assert.equal(await prisma.user.count({ where: { id: { in: [id, otherId] } } }), 2);
});

test('malformed and expired cookies are rejected before financial queries', async () => {
  const id = await account();
  const expired = jwt.sign({ sub: id, exp: 1 }, config.jwtSecret, {
    issuer: config.jwtIssuer, audience: config.jwtAudience, algorithm: 'HS256',
  });
  for (const token of ['malformed', expired]) {
    const response = await fetch(url, { headers: { Cookie: 'accessToken=' + token } });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { status: 'error', message: 'Authentication required' });
  }
});

test('database failures redact internal details from the response and logs', async t => {
  const id = await account();
  const logger = t.mock.method(console, 'error', () => {});
  // Prisma exposes $transaction through a proxy, without a method descriptor.
  const original = prisma.$transaction;
  t.after(() => { prisma.$transaction = original; });
  prisma.$transaction = async () => { throw new Error('private database detail'); };
  const response = await fetch(url, { headers: { Cookie: 'accessToken=' + signAccessToken(id) } });
  assert.equal(response.status, 500);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { status: 'error', message: 'Internal server error' });
  assert.deepEqual(logger.mock.calls[0]?.arguments, ['Unexpected server error']);
});
