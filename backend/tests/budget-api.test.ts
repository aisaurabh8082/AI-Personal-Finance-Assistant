import './guard.cjs';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { config } from '../src/config/env';
import request from 'supertest';
import { afterAll, expect, test, vi } from 'vitest';
import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { signAccessToken } from '../src/services/access-token';
import { currentMonth } from '../src/utils/month';
import { Decimal } from '../src/utils/financial-summary';
import { budgetAlerts } from '../src/services/budget-alert.service';
import { budgetMetrics } from '../src/utils/budget';

afterAll(() => prisma.$disconnect());
const base = '/api/budgets';
const origin = process.env.FRONTEND_ORIGIN!;
const month = '2023-12';
const limit = { month, amount: '50000.00' };
const kinds = ['monthly', 'categories'] as const;

async function fixture() {
  const { id: userId } = await prisma.user.create({ data: {
    fullName: 'Budget Member', email: randomUUID() + '@example.test', mobile: '9876543210',
    passwordHash: 'unused', termsAcceptedAt: new Date(),
  } });
  const headers = { Cookie: 'accessToken=' + signAccessToken(userId), Origin: origin };
  const category = (name: string, type: 'INCOME' | 'EXPENSE' = 'EXPENSE') =>
    prisma.category.create({ data: { userId, name, type, icon: 'home', color: '#123456' } });
  const housing = await category('Housing');
  return {
    userId, headers, category, housing,
    get: (key = month) => request(app).get(base).query({ month: key }).set(headers).expect(200).then(r => r.body.data),
    post: (kind: string, data: object) => request(app).post(base + '/' + kind).set(headers).send(data),
    patch: (kind: string, id: string, data: object) => request(app).patch(base + '/' + kind + '/' + id).set(headers).send(data),
    remove: (kind: string, id: string) => request(app).delete(base + '/' + kind + '/' + id).set(headers).send({}),
    entry: (c: typeof housing, amount: string, date = month + '-01') => request(app).post('/api/transactions')
      .set(headers).send({ categoryId: c.id, type: c.type, description: c.name, amount, transactionDate: date })
      .expect(201).then(r => r.body.data.transaction.id as string),
  };
}

test('status uses exact amounts even when percentages round across a threshold', () => {
  for (const [spent, status, utilization] of [
    ['0', 'ON_TRACK', '0.00'], ['7999.99', 'ON_TRACK', '80.00'],
    ['8000', 'APPROACHING_LIMIT', '80.00'], ['8000.01', 'APPROACHING_LIMIT', '80.00'],
    ['9999.99', 'APPROACHING_LIMIT', '100.00'], ['10000', 'LIMIT_REACHED', '100.00'],
    ['10000.01', 'EXCEEDED', '100.00'], ['15000', 'EXCEEDED', '150.00'],
  ]) expect(budgetMetrics(new Decimal('10000'), new Decimal(spent!))).toMatchObject({ status, utilization });
  for (const value of ['0', '-1', 'NaN', 'Infinity', '0.001'])
    expect(() => budgetMetrics(new Decimal(value), new Decimal(0))).toThrow(RangeError);
  expect(budgetMetrics(new Decimal('0.01'), new Decimal('9007199254740993.02')).remaining).toBe('-9007199254740993.01');
});

test('cookie, origin, JSON and strict input checks', async () => {
  const a = await fixture();
  await request(app).get(base).expect(401);
  await request(app).get(base).set('Cookie', 'accessToken=' + signAccessToken(randomUUID())).expect(401);
  const initial = await request(app).get(base).set(a.headers).expect(200);
  expect(initial.body.data).toEqual({ month: currentMonth(), currency: 'INR', totalExpenses: '0.00',
    alerts: [], overallBudget: null, categoryBudgets: [], categoryBudgetCount: 0, exceededCategoryBudgetCount: 0 });
  for (const kind of kinds) {
    const path = base + '/' + kind;
    const id = randomUUID();
    await request(app).post(path).set('Origin', origin).send({}).expect(401);
    await request(app).patch(path + '/' + id).set('Origin', origin).send({}).expect(401);
    await request(app).delete(path + '/' + id).set('Origin', origin).send({}).expect(401);
    await request(app).post(path).set(a.headers).set('Origin', 'https://invalid.test').send(limit).expect(403);
    await request(app).post(path).set(a.headers).send('text').expect(415);
    await a.patch(kind, id, {}).expect(400);
    await a.patch(kind, id, { amount: '1' }).expect(404);
    await a.patch(kind, 'bad', { amount: '1' }).expect(400);
    await a.remove(kind, 'bad').expect(400);
    await a.remove(kind, id).expect(404);
    const data = kind === 'monthly' ? limit : { ...limit, categoryId: a.housing.id };
    for (const amount of [undefined, 1, '0', '-1', '1.001', '1.', '1e4', ' 1', '1000000000000'])
      await a.post(kind, { ...data, amount }).expect(400);
    for (const key of ['month', 'categoryId', 'categoryType', 'userId', 'id', 'spent'])
      await a.patch(kind, id, { amount: '1', [key]: 'bad' }).expect(400);
    await a.post(kind, { ...data, userId: a.userId }).expect(400);
    await a.post(kind, { amount: '1' }).expect(400);
  }
  await a.post('categories', limit).expect(400);
  await a.post('categories', { ...limit, categoryId: 'bad' }).expect(400);
  await request(app).get(base).set(a.headers).query({ userId: a.userId }).expect(400);
  for (const value of ['9999-12', '0000-01', '2020-13', '2020-1', '2020-01-01', '']) {
    await request(app).get(base).set(a.headers).query({ month: value }).expect(400);
    await a.post('monthly', { ...limit, month: value }).expect(400);
  }
});

test('concurrent inserts, amount-only updates, ownership and independent deletion', async () => {
  const a = await fixture();
  const b = await fixture();
  const income = await a.category('Salary', 'INCOME');
  for (const categoryId of [randomUUID(), income.id, b.housing.id])
    await a.post('categories', { ...limit, categoryId }).expect(400);
  await a.entry(a.housing, '1.01');
  await b.entry(b.housing, '7.00');
  expect((await a.get()).totalExpenses).toBe('1.01');
  for (const kind of kinds) {
    const data = kind === 'monthly' ? limit : { ...limit, categoryId: a.housing.id };
    const responses = await Promise.all([a.post(kind, data), a.post(kind, data)]);
    expect(responses.map(r => r.status).sort()).toEqual([201, 409]);
    const budget = responses.find(r => r.status === 201)!.body.data.budget;
    expect(budget).toEqual({ ...data, id: expect.any(String) });
    expect(await b.get()).toMatchObject({ totalExpenses: '7.00', overallBudget: null, categoryBudgets: [] });
    await b.patch(kind, budget.id, { amount: '1' }).expect(404);
    await b.remove(kind, budget.id).expect(404);
    await a.patch(kind, budget.id, { amount: '0' }).expect(400);
    const response = await a.patch(kind, budget.id, { amount: '1' }).expect(200);
    expect(response.body.data.budget).toEqual({ ...budget, amount: '1.00' });
    const overview = await a.get();
    expect(kind === 'monthly' ? overview.overallBudget : overview.categoryBudgets[0])
      .toMatchObject({ status: 'EXCEEDED', remaining: '-0.01' });
  }
  const overview = await a.get();
  const deleted = await a.remove('monthly', overview.overallBudget.id).expect(200);
  expect(deleted.body).toEqual({ status: 'success', data: { id: overview.overallBudget.id } });
  expect(await a.get()).toMatchObject({ overallBudget: null, categoryBudgetCount: 1 });
  await a.post('monthly', limit).expect(201);
  await a.remove('categories', overview.categoryBudgets[0].id).expect(200);
  expect(await a.get()).toMatchObject({ overallBudget: { spent: '1.01' }, categoryBudgets: [] });
  expect(await prisma.category.count({ where: { id: a.housing.id } })).toBe(1);
});

test('December spending includes archived and unbudgeted expenses, excluding salary and adjacent months', async () => {
  const a = await fixture();
  const groceries = await a.category('Groceries');
  const shopping = await a.category('Shopping');
  await a.entry(await a.category('Salary', 'INCOME'), '100000.00');
  await a.entry(a.housing, '15000.00');
  await a.entry(groceries, '5000.00');
  await a.entry(shopping, '5500.00');
  await a.entry(await a.category('Transport'), '3500.00');
  await a.entry(await a.category('Other expenses'), '6000.00', '2023-12-31');
  for (const [c, amount] of [[a.housing, '18000'], [groceries, '6000'], [shopping, '5000']] as const)
    await a.post('categories', { month, categoryId: c.id, amount }).expect(201);
  expect((await a.get()).overallBudget).toBeNull();
  await a.post('monthly', limit).expect(201);
  await request(app).patch('/api/categories/' + a.housing.id + '/archive').set(a.headers).send({}).expect(200);
  await a.post('categories', { ...limit, month: '2023-11', categoryId: a.housing.id }).expect(400);
  const before = await a.get();
  expect(before).toMatchObject({ totalExpenses: '35000.00', categoryBudgetCount: 3, exceededCategoryBudgetCount: 1,
    overallBudget: { amount: '50000.00', spent: '35000.00', remaining: '15000.00', utilization: '70.00', status: 'ON_TRACK' },
    categoryBudgets: [
      { categoryName: 'Groceries', spent: '5000.00', remaining: '1000.00', utilization: '83.33', status: 'APPROACHING_LIMIT' },
      { categoryName: 'Housing', isArchived: true, categoryIcon: 'home', categoryColor: '#123456',
        spent: '15000.00', remaining: '3000.00', utilization: '83.33', status: 'APPROACHING_LIMIT' },
      { categoryName: 'Shopping', spent: '5500.00', remaining: '-500.00', utilization: '110.00', status: 'EXCEEDED' },
    ] });
  await a.entry(shopping, '99.00', '2023-11-30');
  await a.entry(shopping, '11.10', '2024-01-01');
  expect(await a.get()).toEqual(before);
  expect(await a.get('2024-01')).toMatchObject({ totalExpenses: '11.10', overallBudget: null, categoryBudgets: [] });
  await a.patch('categories', before.categoryBudgets[1].id, { amount: '15000' }).expect(200);
  expect((await a.get()).categoryBudgets[1].status).toBe('LIMIT_REACHED');
});

test('transaction changes affect both categories and months, including leap day', async () => {
  const a = await fixture();
  const food = await a.category('Food');
  for (const categoryId of [food.id, a.housing.id])
    await a.post('categories', { ...limit, categoryId }).expect(201);
  for (const key of [month, '2024-02']) await a.post('monthly', { ...limit, month: key }).expect(201);
  const path = '/api/transactions/' + await a.entry(a.housing, '10.01');
  await request(app).patch(path).set(a.headers).send({ amount: '12.12', categoryId: food.id }).expect(200);
  expect((await a.get()).categoryBudgets).toMatchObject([{ spent: '12.12' }, { spent: '0.00' }]);
  await request(app).patch(path).set(a.headers).send({ transactionDate: '2024-02-29' }).expect(200);
  expect((await a.get()).overallBudget.spent).toBe('0.00');
  expect((await a.get('2024-02')).overallBudget.spent).toBe('12.12');
  await request(app).delete(path).set(a.headers).send({}).expect(200);
  expect((await a.get('2024-02')).overallBudget.spent).toBe('0.00');
});

test('unexpected overview failures are sanitized', async () => {
  const a = await fixture();
  const spy = vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(Error('private'));
  try {
    const response = await request(app).get(base).set(a.headers).expect(500);
    expect(response.body).toEqual({ status: 'error', message: 'Internal server error' });
  } finally { spy.mockRestore(); }
});

test('category creation waits for concurrent archive and rejects the archived category', async () => {
  const a = await fixture();
  let pending!: Promise<number>;
  await prisma.$transaction(async tx => {
    await tx.category.update({ where: { id: a.housing.id }, data: { isArchived: true } });
    pending = a.post('categories', { ...limit, categoryId: a.housing.id }).then(res => res.status);
    await vi.waitFor(async () => {
      const [state] = await tx.$queryRaw<{ waiting: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM pg_locks
          WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS waiting`;
      expect(state?.waiting).toBe(true);
    }, { timeout: 3500 });
  });
  expect(await pending).toBe(400);
  expect((await a.get()).categoryBudgets).toEqual([]);
});

test('alerts use exact status and one stable identity per category', () => {
  for (const [value, severity] of [['7999.99', null], ['8000', 'WARNING'], ['9999.99', 'WARNING'],
    ['10000', 'CRITICAL'], ['10000.01', 'CRITICAL']] as const) {
    const row = { id: randomUUID(), categoryId: randomUUID(), categoryName: 'Food',
      ...budgetMetrics(new Decimal('10000'), new Decimal(value)) };
    const alerts = budgetAlerts(month, null, [row, row]);
    expect(alerts).toHaveLength(severity ? 1 : 0);
    if (severity) expect(alerts[0]).toMatchObject({ severity, month, budgetId: row.id, status: row.status });
    expect(alerts).toEqual(budgetAlerts(month, null, [row]));
  }
});

test('dashboard and budget alerts follow historical expenses and independent limits', async () => {
  const a = await fixture();
  const shopping = await a.category('Shopping');
  const grocery = await a.category('Groceries');
  const transport = await a.category('Transport');
  const dashboard = () => request(app).get('/api/dashboard').query({ month }).set(a.headers).expect(200).then(r => r.body.data);
  for (const [c, amount, spent] of [[a.housing, '18000', '15000'], [grocery, '6000', '4500'],
    [transport, '4000', '1800'], [shopping, '5000', '5500']] as const) {
    await a.post('categories', { month, amount, categoryId: c.id }).expect(201);
    await a.entry(c, spent);
  }
  await a.entry(await a.category('Other expenses'), '13200');
  await a.entry(await a.category('Salary', 'INCOME'), '200000');
  await request(app).patch('/api/categories/' + a.housing.id + '/archive').set(a.headers).send({}).expect(200);
  expect((await dashboard()).budget.alerts).toHaveLength(2);
  await a.post('monthly', limit).expect(201);
  const initial = await a.get();
  const dash = await dashboard();
  expect(dash.budget).toEqual(initial);
  expect(dash.summary.monthlyExpenses).toBe(initial.totalExpenses);
  expect(initial).toMatchObject({ totalExpenses: '40000.00', overallBudget: {
    remaining: '10000.00', status: 'APPROACHING_LIMIT', utilization: '80.00' },
    alerts: [{ categoryName: 'Shopping', utilization: '110.00', severity: 'CRITICAL' },
      { categoryName: 'Housing', utilization: '83.33', severity: 'WARNING' },
      { budgetType: 'MONTHLY_BUDGET', severity: 'WARNING' }] });
  expect((await a.get('2023-11')).alerts).toEqual([]);
  expect((await (await fixture()).get()).alerts).toEqual([]);
  const extra = await a.entry(shopping, '12000');
  const over = await a.get();
  expect(over).toMatchObject({ totalExpenses: '52000.00', overallBudget: {
    remaining: '-2000.00', utilization: '104.00', status: 'EXCEEDED' },
    alerts: [{ exceededAmount: '12500.00', spent: '17500.00' }, { exceededAmount: '2000.00' }, { severity: 'WARNING' }] });
  expect(over.alerts[0].id).toBe(initial.alerts[0].id);
  await request(app).delete('/api/transactions/' + extra).set(a.headers).send({}).expect(200);
  expect(await a.get()).toEqual(initial);
  const id = initial.overallBudget.id;
  const shoppingId = initial.alerts[0].budgetId;
  await a.patch('monthly', id, { amount: '60000' }).expect(200);
  const raised = await a.get();
  expect(raised.overallBudget).toMatchObject({ remaining: '20000.00', utilization: '66.67', status: 'ON_TRACK' });
  expect(raised.alerts).toHaveLength(2);
  await a.patch('categories', shoppingId, { amount: '10000' }).expect(200);
  const reduced = await a.get();
  expect(reduced.alerts).toHaveLength(1);
  expect(reduced.categoryBudgets).toContainEqual(expect.objectContaining({ id: shoppingId, utilization: '55.00', status: 'ON_TRACK' }));
  await a.patch('monthly', id, { amount: '40000' }).expect(200);
  expect((await a.get()).alerts[0].status).toBe('LIMIT_REACHED');
  await a.remove('monthly', id).expect(200);
  expect((await a.get()).alerts).toEqual(reduced.alerts);
  await a.remove('categories', reduced.alerts[0].budgetId).expect(200);
  expect((await dashboard()).budget.alerts).toEqual([]);
});

test('all routes reject invalid and expired sessions, every write requires trusted origin', async () => {
  const a = await fixture();
  const expired = jwt.sign({}, config.jwtSecret, { subject: a.userId, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: -1 });
  for (const token of ['invalid', expired]) {
    const headers = { Origin: origin, Cookie: 'accessToken=' + token };
    await request(app).get(base).set(headers).expect(401);
    for (const kind of kinds) {
      const path = base + '/' + kind;
      await request(app).post(path).set(headers).send(limit).expect(401);
      for (const method of ['patch', 'delete'] as const)
        await request(app)[method](path + '/' + randomUUID()).set(headers).send({}).expect(401);
    }
  }
  for (const kind of kinds) {
    for (const method of ['post', 'patch', 'delete'] as const) {
      const path = base + '/' + kind + (method === 'post' ? '' : '/' + randomUUID());
      await request(app)[method](path).set('Cookie', a.headers.Cookie).send({}).expect(403);
      await request(app)[method](path).set(a.headers).set('Origin', 'https://invalid.test').send({}).expect(403);
      await request(app)[method](path).set(a.headers).send({ ...limit, unexpected: true }).expect(400);
    }
  }
  const malformed = await request(app).post(base + '/monthly').set(a.headers).type('json').send('{').expect(400);
  expect(malformed.body).toEqual({ status: 'error', message: 'Request failed' });
  expect((await a.get()).overallBudget).toBeNull();
});

test('seven limits reconcile with ledger and dashboard, then four alerts resolve independently', async () => {
  const a = await fixture();
  const dashboard = () => request(app).get('/api/dashboard').query({ month }).set(a.headers).expect(200).then(r => r.body.data);
  const salary = await a.category('Salary', 'INCOME');
  const shopping = await a.category('Shopping');
  const rows = [
    [a.housing, '18000.00', '15000.00', '3000.00', '83.33', 'APPROACHING_LIMIT'],
    [await a.category('Groceries'), '6000.00', '4500.50', '1499.50', '75.01', 'ON_TRACK'],
    [await a.category('Transport'), '4000.00', '1800.00', '2200.00', '45.00', 'ON_TRACK'],
    [shopping, '5000.00', '5500.00', '-500.00', '110.00', 'EXCEEDED'],
    [await a.category('Healthcare'), '2500.00', '2500.00', '0.00', '100.00', 'LIMIT_REACHED'],
    [await a.category('Food & Dining'), '5000.00', '3200.00', '1800.00', '64.00', 'ON_TRACK'],
    [await a.category('Utilities'), '3000.00', '2100.00', '900.00', '70.00', 'ON_TRACK'],
  ] as const;
  const ids = new Map<string, string>();
  const overall = await a.post('monthly', { month, amount: '45000.00' }).expect(201);
  const monthlyId = overall.body.data.budget.id;
  expect(await a.get()).toMatchObject({ categoryBudgets: [], alerts: [], overallBudget: {
    spent: '0.00', remaining: '45000.00', utilization: '0.00', status: 'ON_TRACK' } });
  for (const [c, amount, spent] of rows) {
    const response = await a.post('categories', { month, amount, categoryId: c.id }).expect(201);
    ids.set(c.name, response.body.data.budget.id);
    await a.entry(c, spent);
  }
  await a.entry(await a.category('Entertainment'), '1400.00', '2023-12-31');
  const initial = await a.get();
  await a.entry(salary, '100000.00');
  await a.entry(await a.category('Freelancing', 'INCOME'), '25000.00');
  expect(await a.get()).toEqual(initial);
  const dash = await dashboard();
  expect(dash.budget).toEqual(initial);
  expect(dash.summary).toMatchObject({ monthlyIncome: '125000.00', monthlyExpenses: '36000.50', netSavings: '88999.50',
    openingBalance: '0.00', closingBalance: '88999.50', savingsRate: '71.20' });
  expect(dash.cashFlow.at(-1)).toEqual({ month, income: '125000.00', expenses: '36000.50' });
  expect(dash.spendingBreakdown).toHaveLength(8);
  expect(dash.recentTransactions).toHaveLength(5);
  expect(initial).toMatchObject({ currency: 'INR', totalExpenses: '36000.50', categoryBudgetCount: 7, exceededCategoryBudgetCount: 1,
    overallBudget: { amount: '45000.00', spent: '36000.50', remaining: '8999.50', utilization: '80.00', status: 'APPROACHING_LIMIT' } });
  for (const [c, amount, spent, remaining, utilization, status] of rows)
    expect(initial.categoryBudgets).toContainEqual(expect.objectContaining({ categoryId: c.id, amount, spent, remaining, utilization, status }));
  expect(initial.alerts.map((x: { severity: string }) => x.severity)).toEqual(['CRITICAL','CRITICAL','WARNING','WARNING']);
  const path = '/api/transactions/' + await a.entry(shopping, '10000.00');
  const over = await a.get();
  expect(over).toMatchObject({ totalExpenses: '46000.50', overallBudget: { remaining: '-1000.50', utilization: '102.22', status: 'EXCEEDED' } });
  expect(over.categoryBudgets).toContainEqual(expect.objectContaining({ categoryId: shopping.id, spent: '15500.00', remaining: '-10500.00' }));
  expect((await dashboard()).budget).toEqual(over);
  await request(app).patch(path).set(a.headers).send({ type: 'INCOME', categoryId: salary.id }).expect(200);
  expect(await a.get()).toEqual(initial);
  await request(app).patch(path).set(a.headers).send({ type: 'EXPENSE', categoryId: shopping.id }).expect(200);
  expect(await a.get()).toEqual(over);
  await request(app).delete(path).set(a.headers).send({}).expect(200);
  expect(await a.get()).toEqual(initial);
  for (const [name, amount, count] of [['Overall','60000',3], ['Shopping','10000',2], ['Healthcare','4000',1], ['Housing','25000',0]] as const) {
    const id = name === 'Overall' ? monthlyId : ids.get(name)!;
    await a.patch(name === 'Overall' ? 'monthly' : 'categories', id, { amount }).expect(200);
    const data = await a.get();
    expect(data.alerts).toHaveLength(count);
    expect(data.alerts).not.toContainEqual(expect.objectContaining({ budgetId: id }));
    expect((await dashboard()).budget).toEqual(data);
  }
});

test('overview query count stays bounded as configured categories grow', async () => {
  const a = await fixture();
  const spy = vi.spyOn(pg.Client.prototype, 'query');
  try {
    const counts: number[][] = [];
    for (const count of [1, 25]) {
      for (let i = counts.length; i < count; i++) {
        const c = await a.category('Custom ' + i);
        await a.post('categories', { ...limit, categoryId: c.id }).expect(201);
        await a.entry(c, '0.01');
      }
      const reads = [];
      for (const endpoint of [base, '/api/dashboard']) {
        spy.mockClear();
        const res = await request(app).get(endpoint).query({ month }).set(a.headers).expect(200);
        expect((res.body.data.budget ?? res.body.data).categoryBudgets).toHaveLength(count);
        const queries = spy.mock.calls.map(([q]) => typeof q === 'string' ? q : q.text);
        const n = queries.filter(q => /^\s*SELECT/i.test(q)).length;
        console.info('Budget QA', endpoint, count, 'categories SELECT count', n);
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThanOrEqual(8);
        reads.push(n);
      }
      counts.push(reads);
    }
    expect(counts[1]).toEqual(counts[0]);
  } finally { spy.mockRestore(); }
});
