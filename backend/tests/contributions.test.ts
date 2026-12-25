import './guard.cjs';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import pg from 'pg';
import { vi } from 'vitest';
import { Decimal } from '../src/utils/financial-summary';
import { progress } from '../src/utils/goal';
import { reached } from '../src/services/goal-milestones';
import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { config } from '../src/config/env';
import { signAccessToken } from '../src/services/access-token';
import { currentDate, currentMonth, monthStart } from '../src/utils/month';

const base = '/api/goals';
const users: string[] = [];
beforeAll(async () => {
  const [db] = await prisma.$queryRaw<{ name: string, role: string }[]>`SELECT current_database() AS name, current_user AS role`;
  expect(db).toEqual({ name: 'ai_finance_assistant_test', role: 'auth_test' });
});
afterAll(async () => {
  try {
    if (!users.length) return;
    const where = { userId: { in: users } };
    await prisma.$transaction([
      prisma.goalReceipt.deleteMany({ where }), prisma.goalMilestone.deleteMany({ where }), prisma.goalContribution.deleteMany({ where }),
      prisma.financialGoal.deleteMany({ where }), prisma.transaction.deleteMany({ where }),
      prisma.monthlyBudget.deleteMany({ where }), prisma.category.deleteMany({ where }),
      prisma.user.deleteMany({ where: { id: { in: users } } }),
    ]);
  } finally { await prisma.$disconnect(); }
});

async function fixture(income = '100', target = '100') {
  const { id: userId } = await prisma.user.create({ data: {
    fullName: 'Ledger Test', email: randomUUID() + '@example.test', mobile: '9876543210',
    passwordHash: 'unused', termsAcceptedAt: new Date(),
  } });
  users.push(userId);
  const headers = { Cookie: 'accessToken=' + signAccessToken(userId), Origin: config.frontendOrigin };
  const category = (type: 'INCOME' | 'EXPENSE') => prisma.category.create({ data: { userId, type, name: randomUUID() } });
  const expense = await category('EXPENSE');
  const record = (amount: string) => request(app).post('/api/transactions').set(headers).send({
    type: 'EXPENSE', description: 'Purchase', amount, categoryId: expense.id, transactionDate: currentDate(),
  });
  if (income) await prisma.transaction.create({ data: { userId, categoryId: (await category('INCOME')).id,
    type: 'INCOME', amount: income, description: 'Salary', transactionDate: new Date(currentDate()) } });
  const goal = (targetAmount: string, name = 'Travel') => prisma.financialGoal.create({ data: {
    userId, targetAmount, name, category: name === 'Travel' ? 'TRAVEL' : 'VEHICLE',
    targetDate: new Date('2099-01-01'), createdAt: new Date('2020-01-01'),
  } });
  const { id } = await goal(target, 'Dream Car');
  const get = (path: string) => request(app).get(path).set(headers);
  const post = (path: string, data: object) => request(app).post(base + '/' + path).set(headers).send(data);
  const add = (amount: string, goalId = id, fields = {}) => post(goalId + '/contributions', { amount, ...fields });
  const take = (amount: string, fields = {}) => post(id + '/withdrawals', { amount, ...fields });
  const patch = (path: string, data = {}) => request(app).patch(base + '/' + id + path).set(headers).send(data);
  const archive = (goalId = id) => request(app).delete(base + '/' + goalId).set(headers).send({});
  const history = (query = {}, goalId = id) => get(base + '/' + goalId + '/contributions').query(query);
  const savings = () => get(base + '/available-savings').expect(200).then(r => r.body.data);
  const balance = () => get(base + '/' + id).expect(200).then(r => r.body.data.goal.allocatedSavings);
  return { userId, headers, id, goal, add, take, patch, archive, history, savings, record, balance, get };
}

test('car and travel allocations, dashboard, budgets, expense shortfall and automatic release', async () => {
  const a = await fixture('100000','1000000');
  const travel = await a.goal('200000');
  await a.record('40000').expect(201);
  await prisma.monthlyBudget.create({ data: { userId: a.userId, amount: '50000', month: monthStart(currentMonth()) } });
  const financials = async () => {
    const dashboard = (await a.get('/api/dashboard').query({ month: currentMonth() }).expect(200)).body.data;
    return { summary: dashboard.summary, budget: dashboard.budget,
      transactions: await prisma.transaction.findMany({ where: { userId: a.userId }, orderBy: { id: 'asc' } }) };
  };
  const original = await financials();
  await a.add('25000').expect(201);
  expect((await a.savings()).unallocatedSavings).toBe('35000.00');
  await a.add('10000',travel.id).expect(201);
  expect(await a.savings()).toMatchObject({ totalAllocatedSavings: '35000.00', unallocatedSavings: '25000.00' });
  await a.add('10000').expect(201);
  expect(await a.balance()).toBe('35000.00');
  const before = await a.savings();
  expect(before).toMatchObject({ totalAllocatedSavings: '45000.00', unallocatedSavings: '15000.00' });
  await a.add('20000').expect(409);
  expect(await a.savings()).toEqual(before);
  await a.take('5000').expect(201);
  expect(await a.balance()).toBe('30000.00');
  expect(await a.savings()).toMatchObject({ totalAllocatedSavings: '40000.00', unallocatedSavings: '20000.00' });
  expect(await financials()).toEqual(original);
  const expense = (await a.record('25000').expect(201)).body.data.transaction.id;
  expect(await a.savings()).toMatchObject({ totalRecordedIncome: '100000.00', totalRecordedExpenses: '65000.00',
    totalRecordedSavings: '35000.00', totalAllocatedSavings: '40000.00', allocationShortfall: '5000.00', unallocatedSavings: '0.00' });
  await a.add('1').expect(409);
  const afterExpense = await financials();
  await a.archive(travel.id).expect(200);
  expect(await financials()).toEqual(afterExpense);
  expect(await a.savings()).toMatchObject({ totalAllocatedSavings: '30000.00', unallocatedSavings: '5000.00', allocationShortfall: '0.00' });
  const rows = (await a.history({}, travel.id)).body.data.contributions;
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ amount: '10000.00', type: 'WITHDRAWAL', notes: expect.stringContaining('archival') });
  expect(rows[1].type).toBe('CONTRIBUTION');
  const url = '/api/transactions/' + expense;
  await request(app).patch(url).set(a.headers).send({ amount: '40000' }).expect(200);
  expect((await a.savings()).allocationShortfall).toBe('10000.00');
  await a.take('1000').expect(201);
  await request(app).delete(url).set(a.headers).send({}).expect(200);
  expect((await a.savings()).unallocatedSavings).toBe('31000.00');
});

test('exact completion, lifecycle and reopening', async () => {
  const a = await fixture();
  await a.take('1').expect(409);
  await a.add('101').expect(409);
  expect((await a.add('100').expect(201)).body.data.goal.effectiveStatus).toBe('COMPLETED');
  await a.add('1').expect(409);
  expect((await a.take('1').expect(201)).body.data.goal.effectiveStatus).toBe('ACTIVE');
  await a.patch('/pause').expect(200);
  await a.add('1').expect(409);
  expect((await a.take('9')).body.data.goal.effectiveStatus).toBe('PAUSED');
  await a.patch('/resume').expect(200);
  await prisma.financialGoal.update({ where: { id: a.id }, data: { targetDate: new Date('2021-01-01') } });
  await a.add('10').expect(201);
  expect((await a.take('100')).body.data.goal.effectiveStatus).toBe('OVERDUE');
  await a.archive().expect(200);
  await a.add('1').expect(409);
  await a.take('1').expect(409);
  expect(await a.balance()).toBe('0.00');
});

test('ordered ledger, backdated rollback, inclusive history and empty pages', async () => {
  const a = await fixture();
  expect((await a.history()).body.data.contributions).toEqual([]);
  const day = '2021-02-01';
  await a.add('10', a.id, { contributionDate: day }).expect(201);
  await a.take('9', { withdrawalDate: '2021-02-03' }).expect(201);
  await a.add('80').expect(201);
  const key = randomUUID();
  const backdate = (amount: string) => a.take(amount, { withdrawalDate: '2021-02-02' }).set('Idempotency-Key', key);
  expect((await backdate('2').expect(409)).body.errors.code).toEqual(['INVALID_HISTORICAL_BALANCE']);
  expect(await a.balance()).toBe('81.00');
  await backdate('1').expect(201);
  for (let i = 0; i < 7; i++) await a.add('1').expect(201);
  const asc = (await a.history({ limit: 25, sortOrder: 'asc' }).expect(200)).body.data.contributions;
  expect(asc).toHaveLength(11);
  expect(asc[0]).not.toHaveProperty('userId');
  expect((await a.history()).body.data.contributions).toEqual([...asc].reverse().slice(0,10));
  expect((await a.history({ page: 2 })).body.data.contributions).toEqual([asc[0]]);
  expect((await a.history({ page: 3 })).body.data.contributions).toEqual([]);
  expect((await a.history({ type: 'WITHDRAWAL', startDate: day, endDate: '2021-02-03' })).body.data.contributions).toEqual(asc.slice(1,3).reverse());
  for (const q of [{ limit: 20 }, { page: 99999 }, { startDate: '2020-02-31' }, { startDate: day, endDate: '2020-01-01' },
    { type: 'EXPENSE' }, { sortOrder: 'invalid' }, { userId: a.userId }]) await a.history(q).expect(400);
});

test('strict inputs, owner isolation, cookie authentication and origin checks', async () => {
  const a = await fixture(''), b = await fixture();
  expect(await a.savings()).toMatchObject({ totalRecordedIncome: '0.00', totalRecordedExpenses: '0.00', unallocatedSavings: '0.00' });
  const path = base + '/' + a.id;
  const expired = jwt.sign({}, config.jwtSecret, { subject: a.userId, issuer: config.jwtIssuer!,
    audience: config.jwtAudience!, expiresIn: -1 });
  for (const url of [base + '/available-savings', path + '/contributions']) {
    await request(app).get(url).expect(401);
    for (const token of ['bad', expired]) await request(app).get(url).set('Cookie', 'accessToken=' + token).expect(401);
  }
  await b.history({}, a.id).expect(404);
  await b.archive(a.id).expect(404);
  for (const suffix of ['/contributions','/withdrawals']) {
    const url = path + suffix;
    const body = { amount: '1' };
    await request(app).post(url).set('Origin', config.frontendOrigin).send(body).expect(401);
    await request(app).post(url).set('Cookie', a.headers.Cookie).send(body).expect(403);
    await request(app).post(url).set(a.headers).set('Origin','https://example.org').send(body).expect(403);
    await request(app).post(url).set(b.headers).send(body).expect(404);
    await request(app).post(base + '/' + randomUUID() + suffix).set(a.headers).send(body).expect(404);
    const date = suffix === '/contributions' ? 'contributionDate' : 'withdrawalDate';
    for (const extra of [{ notes: 'x'.repeat(501) }, { notes: 1 }, { userId: b.userId }, { type: 'CONTRIBUTION' },
      { goalId: b.id }, { [date]: '2019-01-01' }, { [date]: '2025-02-29' }, { [date]: '2099-01-01' },
      ...['0','-1','1e1','1.001','1000000000000','abc',1].map(amount => ({ amount }))]) {
      await request(app).post(url).set(a.headers).send({ ...body, ...extra }).expect(400);
    }
  }
  await a.add('1').set('Idempotency-Key','bad key').expect(400);
});

test('concurrent and delayed retries return original response, keys scoped to user and payload', async () => {
  const a = await fixture();
  const key = randomUUID();
  const submit = (amount: string, id = a.id) => a.add(amount, id).set('Idempotency-Key', key);
  const [first, second] = await Promise.all([submit('50').expect(201), submit('50.00').expect(201)]);
  expect(second.body).toEqual(first.body);
  const withdrawal = () => a.take('5').set('Idempotency-Key', key + '-w').expect(201);
  expect((await withdrawal()).body).toEqual((await withdrawal()).body);
  expect((await submit('50')).body).toEqual(first.body);
  await submit('40').expect(409);
  await submit('50',(await a.goal('100')).id).expect(409);
  await a.take('50').set('Idempotency-Key',key).expect(409);
  const b = await fixture();
  await b.add('50').set('Idempotency-Key',key).expect(201);
  expect(await a.balance()).toBe('45.00');
  expect(await prisma.goalContribution.count({ where: { goalId: a.id } })).toBe(2);
});

test('same and different goals share funds, competing withdrawals cannot overdraw', async () => {
  for (const same of [true,false]) {
    const a = await fixture();
    const id = same ? a.id : (await a.goal('100')).id;
    const results = await Promise.all([a.add('70'), a.add('70',id)]);
    expect(results.map(r => r.status).sort()).toEqual([201,409]);
    expect((await a.savings()).totalAllocatedSavings).toBe('70.00');
    if (same) {
      const withdrawals = await Promise.all([a.take('50'), a.take('50')]);
      expect(withdrawals.map(r => r.status).sort()).toEqual([201,409]);
      expect(await a.balance()).toBe('20.00');
    }
  }
});

test('target, expense and archive races leave serial outcomes', async () => {
  const a = await fixture();
  const [add, edit] = await Promise.all([a.add('80'), a.patch('', { targetAmount: '40' })]);
  expect([[201,409],[409,200]]).toContainEqual([add.status, edit.status]);
  expect(await a.balance()).toBe(add.status === 201 ? '80.00' : '0.00');
  const b = await fixture();
  const [deposit] = await Promise.all([b.add('80'), b.record('50').expect(201)]);
  expect([201,409]).toContain(deposit.status);
  expect(await b.savings()).toMatchObject({ totalRecordedSavings: '50.00',
    totalAllocatedSavings: deposit.status === 201 ? '80.00' : '0.00',
    allocationShortfall: deposit.status === 201 ? '30.00' : '0.00' });
  for (const withdraw of [true,false]) {
    const c = await fixture();
    await c.add('50').expect(201);
    const [result] = await Promise.all([withdraw ? c.take('10') : c.add('10'), c.archive().expect(200), c.archive().expect(200)]);
    expect([201,409]).toContain(result.status);
    expect(await c.balance()).toBe('0.00');
    expect((await c.savings()).unallocatedSavings).toBe('100.00');
    const rows = await prisma.goalContribution.findMany({ where: { goalId: c.id } });
    expect(rows.filter(r => r.notes?.includes('archival'))).toHaveLength(1);
    expect(rows).toHaveLength(result.status === 201 ? 3 : 2);
  }
});

test('archived imbalance blocks availability and summary', async () => {
  const a = await fixture();
  await a.add('1').expect(201);
  await prisma.financialGoal.update({ where: { id: a.id }, data: { lifecycleStatus: 'ARCHIVED', archivedAt: new Date() } });
  for (const endpoint of ['/summary','/available-savings']) {
    expect((await a.get(base + endpoint).expect(409)).body).toEqual({
      status: 'error', message: 'Inconsistent goal ledger. Reconciliation required.',
    });
  }
});

test('goal snapshot, exact milestone crossings, replay, concurrent writes and retention', async () => {
  const a = await fixture('100000', '100000');
  const endpoint = base + '/notifications';
  const read = () => a.get(endpoint).expect(200).then(r => r.body.data);
  const dashboard = () => a.get('/api/dashboard?month=2020-01').expect(200).then(r => r.body.data.financialGoals);
  await request(app).get(endpoint).expect(401);
  expect((await dashboard()).preview).toHaveLength(1);
  const first = await a.add('24999.99').expect(201);
  expect(first.body.data.goal.progressPercentage).toBe('25.00');
  expect((await read()).achievements).toHaveLength(0);
  const key = randomUUID();
  for (let i = 0; i < 2; i++) await a.add('50000.01').set('Idempotency-Key', key).expect(201);
  expect((await read()).achievements.map((r: { milestonePercentage: number }) => r.milestonePercentage)).toEqual([75,50,25]);
  await Promise.all([a.add('12500').expect(201), a.add('12500').expect(201)]);
  expect(await dashboard()).toMatchObject({ completedGoals: 1, totalAllocatedSavings: '100000.00', overallProgress: '100.00' });
  await a.take('75000').expect(201);
  await a.add('75000').expect(201);
  await a.patch('', { targetAmount: '200000' }).expect(200);
  await a.patch('', { targetAmount: '100000' }).expect(200);
  await a.archive().expect(200);
  expect((await read()).achievements).toHaveLength(4);
  expect(await dashboard()).toMatchObject({ totalGoals: 0, preview: [] });
  expect((await (await fixture()).get(endpoint)).body.data.achievements).toEqual([]);
});

test('silent prior allocation, target crossing, deadlines, preview bound and shortfall resolution', async () => {
  const a = await fixture();
  const read = () => a.get(base + '/notifications').expect(200).then(r => r.body.data);
  await prisma.goalContribution.create({ data: { goalId: a.id, userId: a.userId, type: 'CONTRIBUTION',
    contributionDate: new Date(currentDate()), amount: '50' } });
  await a.patch('', { targetAmount: '50' }).expect(200);
  expect((await read()).achievements.map((r: { milestonePercentage: number }) => r.milestonePercentage)).toEqual([100,75]);
  await a.record('75').expect(201);
  expect((await read()).alerts[0].allocationShortfall).toBe('25.00');
  await a.take('25').expect(201);
  await prisma.financialGoal.update({ where: { id: a.id }, data: { targetDate: new Date(currentDate()) } });
  for (let i = 0; i < 5; i++) await a.goal('100');
  const snapshot = (await a.get('/api/dashboard?month=2020-01')).body.data.financialGoals;
  expect(snapshot.preview).toHaveLength(4);
  expect(snapshot.preview[0].id).toBe(a.id);
  expect((await read()).alerts).toMatchObject([{ stage: 'TODAY', severity: 'CRITICAL' }]);
  await a.patch('/pause').expect(200);
  expect((await read()).alerts).toEqual([]);
  await a.patch('/resume').expect(200);
  await a.add('25').expect(409);
  await a.archive().expect(200);
  expect((await read()).alerts).toEqual([]);
});

test('deadline stages use Kolkata days including end boundaries', async () => {
  const { deadlineStage } = await import('../src/services/goal-notifications');
  const start = currentDate(new Date('2026-12-31T18:30:00Z'));
  expect(start).toBe('2027-01-01');
  for (const [days, stage] of [[-1,'OVERDUE'],[0,'TODAY'],[1,'WEEK'],[7,'WEEK'],[8,'FORTNIGHT'],
    [15,'FORTNIGHT'],[16,'MONTH'],[30,'MONTH'],[31,undefined]] as const) {
    expect(deadlineStage(start, new Date(Date.UTC(2027,0,1 + days)).toISOString().slice(0,10))?.stage).toBe(stage);
  }
});

test.each([25, 50, 75, 100])('exact threshold %i ignores rounded display one paisa below', threshold => {
  const target = new Decimal('1000000.00');
  const boundary = target.times(threshold).div(100);
  const below = boundary.minus('0.01');
  expect(progress(below, target)).toBe(threshold + '.00');
  expect(reached(below, target, threshold)).toBe(false);
  expect(reached(boundary, target, threshold)).toBe(true);
  expect(reached(boundary.plus('0.01'), target, threshold)).toBe(true);
});

test('three goals reconcile to recorded cash flow through shortfall, release and recurrence', async () => {
  const a = await fixture('200000.00', '1000000.00');
  const where = { userId: a.userId };
  await a.record('80000.00').expect(201);
  await prisma.monthlyBudget.create({ data: { ...where, month: monthStart(currentMonth()), amount: '100000.00' } });
  const emergency = (await request(app).post(base).set(a.headers).send({
    name: 'Emergency Fund', category: 'EMERGENCY_FUND', targetAmount: '300000.00', targetDate: '2099-01-01',
  }).expect(201)).body.data.goal;
  const travel = await a.goal('200000.00');
  const dashboard = async () => {
    const { summary, budget } = (await a.get('/api/dashboard?month=' + currentMonth()).expect(200)).body.data;
    return { balance: summary.totalBalance, budget, records: await prisma.transaction.findMany({ where, orderBy: { id: 'asc' } }) };
  };
  const ledger = () => prisma.goalContribution.findMany({ where, orderBy: { id: 'asc' } });
  const alerts = async () => (await a.get(base + '/notifications').expect(200)).body.data.alerts;
  const initial = await dashboard();
  expect(initial.balance).toBe('120000.00');
  expect(initial.budget.overallBudget.utilization).toBe('80.00');
  await a.add('50000.00').expect(201);
  await a.add('30000.00', emergency.id).expect(201);
  await a.add('20000.00', travel.id).expect(201);
  expect((await a.get(base + '/summary').expect(200)).body.data).toMatchObject({
    totalGoals: 3, totalTargetAmount: '1500000.00', totalAllocatedSavings: '100000.00',
    totalRecordedSavings: '120000.00', unallocatedSavings: '20000.00', overallProgress: '6.67', allocationShortfall: '0.00',
  });
  await a.add('15000.00').expect(201);
  const before = await ledger();
  const savings = await a.savings();
  expect(savings.unallocatedSavings).toBe('5000.00');
  const rejected = await a.add('10000.00').set('Idempotency-Key', randomUUID()).expect(409);
  expect(rejected.body.errors.code).toEqual(['INSUFFICIENT_AVAILABLE_SAVINGS']);
  expect(await prisma.goalReceipt.count({ where })).toBe(0);
  expect(await ledger()).toEqual(before);
  expect(await a.savings()).toEqual(savings);
  await a.take('10000.00').expect(201);
  expect(await a.balance()).toBe('55000.00');
  expect((await a.savings()).unallocatedSavings).toBe('15000.00');
  expect(await dashboard()).toEqual(initial);
  await a.record('25000.00').expect(201);
  const afterExpense = await dashboard();
  expect(await a.savings()).toMatchObject({ totalRecordedSavings: '95000.00', totalAllocatedSavings: '105000.00',
    allocationShortfall: '10000.00', unallocatedSavings: '0.00' });
  expect(await alerts()).toMatchObject([{ kind: 'SHORTFALL', allocationShortfall: '10000.00' }]);
  await a.archive(travel.id).expect(200);
  expect(await dashboard()).toEqual(afterExpense);
  expect(await a.savings()).toMatchObject({ totalAllocatedSavings: '85000.00', unallocatedSavings: '10000.00', allocationShortfall: '0.00' });
  expect(await alerts()).toEqual([]);
  expect(await ledger()).toEqual(expect.arrayContaining(before));
  expect((await a.history({}, travel.id)).body.data.contributions).toMatchObject([
    { type: 'WITHDRAWAL', amount: '20000.00' }, { type: 'CONTRIBUTION', amount: '20000.00' },
  ]);
  await a.record('10000.01').expect(201);
  expect(await alerts()).toMatchObject([{ kind: 'SHORTFALL', allocationShortfall: '0.01' }]);
});

test('database rejects duplicate receipt keys and invalid, duplicate or foreign milestone rows', async () => {
  const a = await fixture(), b = await fixture();
  const key = randomUUID();
  await a.add('25').set('Idempotency-Key', key).expect(201);
  const second = (await a.add('1').expect(201)).body.data.contribution;
  const data = { userId: a.userId, goalId: a.id, milestonePercentage: 25,
    allocatedAmountAtAchievement: '25.00', targetAmountAtAchievement: '100.00' };
  await expect(prisma.goalMilestone.create({ data })).rejects.toMatchObject({ code: 'P2002' });
  await expect(prisma.goalMilestone.create({ data: { ...data, milestonePercentage: 26 } }))
    .rejects.toThrow(/goal_milestones_valid_threshold/);
  await expect(prisma.goalMilestone.create({ data: { ...data, userId: b.userId, milestonePercentage: 50 } }))
    .rejects.toMatchObject({ code: 'P2003' });
  const receipt = { userId: a.userId, key, entryId: second.id, fingerprint: 'a'.repeat(64), response: {} };
  await expect(prisma.goalReceipt.create({ data: receipt })).rejects.toMatchObject({ code: 'P2002' });
  expect(await prisma.goalMilestone.count({ where: { goalId: a.id } })).toBe(1);
});

test('current deadlines exclude completed, paused and archived goals and are owner scoped', async () => {
  const a = await fixture(), b = await fixture();
  const end = base + '/notifications';
  const alerts = async () => (await a.get(end).expect(200)).body.data.alerts;
  await a.patch('', { targetDate: currentDate() }).expect(200);
  expect(await alerts()).toMatchObject([{ stage: 'TODAY', goalId: a.id }]);
  await a.patch('/pause').expect(200);
  expect(await alerts()).toEqual([]);
  await a.patch('/resume').expect(200);
  await a.add('100').expect(201);
  expect(await alerts()).toEqual([]);
  await a.take('1').expect(201);
  expect(await alerts()).toHaveLength(1);
  expect((await b.get(end)).body.data).toEqual({ alerts: [], achievements: [] });
  await b.get(end + '?userId=' + a.userId).expect(400);
  await a.archive().expect(200);
  expect(await alerts()).toEqual([]);
});

test('goal query counts stay constant from one to 25 goals, including SQL common table expressions', async () => {
  const a = await fixture();
  const spy = vi.spyOn(pg.Client.prototype, 'query');
  try {
    const sizes: number[][] = [];
    for (const count of [1,25]) {
      if (count > 1) await prisma.financialGoal.createMany({ data: Array.from({ length: count - 1 }, (_, i) => ({
        userId: a.userId, name: 'QA ' + i, targetDate: new Date('2099-01-01'), category: 'OTHER' as const, targetAmount: '1',
      })) });
      const counts = [];
      for (const path of [base + '?limit=25', base + '/summary', base + '/notifications', '/api/dashboard?month=2020-01']) {
        spy.mockClear();
        await a.get(path).expect(200);
        const reads = spy.mock.calls.filter(([q]) => /^\s*(SELECT|WITH)\b/i.test(typeof q === 'string' ? q : q.text)).length;
        expect(reads).toBeGreaterThan(0);
        counts.push(reads);
      }
      sizes.push(counts);
    }
    expect(sizes[1]).toEqual(sizes[0]);
  } finally { spy.mockRestore(); }
});
