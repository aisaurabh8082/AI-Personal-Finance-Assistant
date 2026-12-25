import './guard.cjs';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { config } from '../src/config/env';
import { signAccessToken } from '../src/services/access-token';
import { currentDate } from '../src/utils/month';
import { Decimal } from '../src/utils/financial-summary';
import { allocation, goalView, periods } from '../src/utils/goal';
import { withFinancialLock } from '../src/services/financial-lock';

const base = '/api/goals';
const ids: string[] = [];
const input = { name: ' Trip ', category: 'TRAVEL', targetAmount: '100.00', targetDate: '2099-01-01' };
beforeAll(async () => {
  const [db] = await prisma.$queryRaw<{ name: string, role: string }[]>`SELECT current_database() AS name, current_user AS role`;
  expect(db).toEqual({ name: 'ai_finance_assistant_test', role: 'auth_test' });
});
afterAll(async () => {
  try {
    if (!ids.length) return;
    const where = { userId: { in: ids } };
    await prisma.$transaction([
      prisma.goalMilestone.deleteMany({ where }), prisma.goalContribution.deleteMany({ where }), prisma.financialGoal.deleteMany({ where }),
      prisma.transaction.deleteMany({ where }), prisma.category.deleteMany({ where }),
      prisma.user.deleteMany({ where: { id: { in: ids } } }),
    ]);
  } finally { await prisma.$disconnect(); }
});

async function member() {
  const { id: userId } = await prisma.user.create({ data: {
    fullName: 'API Member', email: randomUUID() + '@example.test', mobile: '9876543210',
    passwordHash: 'unused', termsAcceptedAt: new Date(),
  } });
  ids.push(userId);
  const headers = { Cookie: 'accessToken=' + signAccessToken(userId), Origin: config.frontendOrigin };
  const get = (path = '') => request(app).get(base + path).set(headers);
  const post = (body: object) => request(app).post(base).set(headers).send(body);
  const create = (fields = {}) => post({ ...input, ...fields }).expect(201).then(r => r.body.data.goal);
  const patch = (path: string, body = {}) => request(app).patch(base + '/' + path).set(headers).send(body);
  const archive = (id: string) => request(app).delete(base + '/' + id).set(headers).send({});
  const ledger = (goalId: string, amount: string, type: 'CONTRIBUTION' | 'WITHDRAWAL' = 'CONTRIBUTION') =>
    prisma.goalContribution.create({ data: { userId, goalId, amount, type, contributionDate: new Date('2020-01-01') } });
  const summary = () => get('/summary').expect(200).then(r => r.body.data);
  return { userId, headers, get, post, create, patch, archive, ledger, summary };
}

test('calendar months, Kolkata midnight, exact completion and upward monthly rounding', () => {
  expect(currentDate(new Date('2026-12-24T18:29:59Z'))).toBe('2026-12-24');
  expect(currentDate(new Date('2026-12-24T18:30:00Z'))).toBe('2026-12-25');
  for (const [start, end, n] of [
    ['2026-12-25','2027-12-25',12], ['2026-12-25','2027-01-26',2],
    ['2026-12-25','2026-12-25',1], ['2026-12-25','2026-12-26',1], ['2026-12-25','2026-12-24',0],
    ['2024-01-31','2024-02-29',1], ['2024-02-29','2025-02-28',12], ['2023-01-31','2023-03-01',2],
  ] as const) expect(periods(start, end)).toBe(n);
  const row = { id: randomUUID(), userId: randomUUID(), category: 'TRAVEL', priority: 'HIGH',
    lifecycleStatus: 'ACTIVE', archivedAt: null, name: 'Trip', description: null, targetAmount: new Decimal('1000000'),
    createdAt: new Date(0), updatedAt: new Date(0), targetDate: new Date('2027-12-25') } as const;
  const net = allocation(new Decimal(300000), new Decimal(50000));
  expect(goalView(row, net, '2026-12-25')).toMatchObject({ allocatedSavings: '250000.00', remainingAmount: '750000.00',
    progressPercentage: '25.00', monthsRemaining: 12, requiredMonthlySavings: '62500.00' });
  expect(goalView(row, new Decimal('999999.99'), '2026-12-25')).toMatchObject({
    progressPercentage: '100.00', effectiveStatus: 'ACTIVE', requiredMonthlySavings: '0.01' });
  expect(goalView({ ...row, lifecycleStatus: 'PAUSED' }, row.targetAmount, '2028-01-01')).toMatchObject({
    effectiveStatus: 'COMPLETED', requiredMonthlySavings: '0.00' });
  expect(goalView({ ...row, lifecycleStatus: 'ARCHIVED' }, row.targetAmount, '2028-01-01')).toMatchObject({
    effectiveStatus: 'ARCHIVED', requiredMonthlySavings: null });
});

test('create strict fields, defaults, empty list, duplicate names and dates', async () => {
  const a = await member();
  expect((await a.get().expect(200)).body.data.goals).toEqual([]);
  const goal = await a.create({ targetDate: currentDate() });
  expect(goal).toMatchObject({ name: 'Trip', priority: 'MEDIUM', effectiveStatus: 'ACTIVE',
    allocatedSavings: '0.00', monthsRemaining: 1, requiredMonthlySavings: '100.00' });
  expect(goal).not.toHaveProperty('userId');
  expect((await a.create()).id).not.toBe(goal.id);
  for (const fields of [
    { name: ' ' }, { name: 'x'.repeat(101) }, { description: 'a'.repeat(501) }, { category: undefined },
    { category: 'Travel' }, { priority: 'urgent' }, { targetDate: '2027-02-29' }, { targetDate: '2001-01-01' },
    { userId: a.userId }, { lifecycleStatus: 'ARCHIVED' }, { allocatedSavings: '4' }, { extra: true },
    ...[3, '1e2', '0', '-1', '1.111', '1000000000000', 'NaN', '1.'].map(targetAmount => ({ targetAmount })),
  ]) await a.post({ ...input, ...fields }).expect(400);
  expect(await prisma.transaction.count({ where: { userId: a.userId } })).toBe(0);
  expect(await prisma.goalContribution.count({ where: { userId: a.userId } })).toBe(0);
});

test('authentication, cookie expiry, Origin, JSON, ownership and protected fields', async () => {
  const a = await member(), b = await member();
  const { id } = await a.create();
  for (const path of ['', '/summary', '/' + id]) await request(app).get(base + path).expect(401);
  for (const path of ['', '/pause', '/resume']) {
    await request(app).patch(base + '/' + id + path).set('Origin', config.frontendOrigin).send({}).expect(401);
    await b.patch(id + path, path ? {} : { name: 'Edit' }).expect(404);
  }
  await request(app).post(base).set('Origin', config.frontendOrigin).send(input).expect(401);
  await request(app).delete(base + '/' + id).set('Origin', config.frontendOrigin).send({}).expect(401);
  const expired = jwt.sign({}, config.jwtSecret, { subject: a.userId, issuer: config.jwtIssuer!,
    audience: config.jwtAudience!, expiresIn: -1 });
  for (const token of ['invalid', expired]) await request(app).get(base).set('Cookie', 'accessToken=' + token).expect(401);
  await request(app).post(base).set('Cookie', a.headers.Cookie).send(input).expect(403);
  await a.post(input).set('Origin', 'https://invalid.example').expect(403);
  await request(app).post(base).set(a.headers).send('text').expect(415);
  await b.archive(id).expect(404);
  await b.get('/' + id).expect(404);
  await a.get('/' + randomUUID()).expect(404);
  await a.get('/bad').expect(400);
  for (const field of ['id','userId','lifecycleStatus','archivedAt','remainingAmount','unknown']) {
    await a.patch(id, { [field]: id }).expect(400);
  }
  await a.patch(id, {}).expect(400);
  await a.patch(id + '/pause', { userId: a.userId }).expect(400);
  expect((await b.get()).body.data.goals).toEqual([]);
  expect((await b.summary()).totalGoals).toBe(0);
});

test('edits, pause, resume, overdue deadlines and zero-net archival preserve history', async () => {
  const a = await member();
  const { id } = await a.create({ description: 'old' });
  await a.ledger(id, '55');
  await a.ledger(id, '5', 'WITHDRAWAL');
  await a.patch(id, { targetAmount: '49.99' }).expect(409);
  expect((await a.patch(id, { targetAmount: '50', description: null }).expect(200)).body.data.goal)
    .toMatchObject({ effectiveStatus: 'COMPLETED', description: null, name: 'Trip' });
  await a.patch(id + '/pause').expect(409);
  expect((await a.patch(id, { targetAmount: '75' })).body.data.goal.effectiveStatus).toBe('ACTIVE');
  await a.patch(id + '/pause').expect(200);
  await a.patch(id + '/resume').expect(200);
  await prisma.financialGoal.update({ where: { id }, data: { targetDate: new Date('2020-01-01') } });
  await a.patch(id, { name: 'Old' }).expect(200);
  await a.patch(id, { targetDate: '2020-01-01' }).expect(200);
  await a.patch(id, { targetDate: '2020-01-02' }).expect(400);
  for (const [action, status] of [['pause','PAUSED'], ['resume','OVERDUE']]) {
    const result = (await a.patch(id + '/' + action).expect(200)).body.data.goal;
    expect(result).toMatchObject({ effectiveStatus: status, allocatedSavings: '50.00', requiredMonthlySavings: null });
    expect((await a.patch(id + '/' + action)).body.data.goal).toEqual(result);
  }
  await a.ledger(id, '50', 'WITHDRAWAL');
  const archived = (await a.archive(id).expect(200)).body.data.goal;
  expect(archived.archivedAt).toBeTruthy();
  expect((await a.archive(id)).body.data.goal).toEqual(archived);
  expect((await a.get('/' + id)).body.data.goal).toEqual(archived);
  await a.patch(id, { name: 'blocked' }).expect(409);
  await a.patch(id + '/pause').expect(409);
  await a.patch(id + '/resume').expect(409);
  expect(await prisma.goalContribution.count({ where: { goalId: id } })).toBe(3);
  expect((await a.get()).body.data.goals).toEqual([]);
  expect((await a.get('?includeArchived=true&status=ARCHIVED')).body.data.goals).toEqual([archived]);
  expect((await a.summary()).totalGoals).toBe(0);
});

test('literal search, stable pages, derived filtering and exact progress order', async () => {
  const a = await member();
  const { id } = await a.create({ name: "100%_O'Brien", priority: 'HIGH', targetDate: '2098-02-01' });
  await a.ledger(id, '100');
  await prisma.financialGoal.createMany({ data: Array.from({ length: 11 }, (_, i) => ({
    userId: a.userId, name: 'Reserve' + i, category: 'OTHER' as const, targetAmount: '10', targetDate: new Date('2099-01-01'),
  })) });
  const list = (q: object) => a.get().query(q).expect(200).then(r => r.body.data);
  for (const query of [{ search: " %_o'B " }, { category: 'TRAVEL' }, { priority: 'HIGH' }, { status: 'COMPLETED' }]) {
    expect((await list(query)).goals.map((g: { id: string }) => g.id)).toEqual([id]);
  }
  expect((await list({ sortBy: 'progress' })).goals[0].id).toBe(id);
  expect((await list({ sortBy: 'targetDate', sortOrder: 'asc' })).goals[0].id).toBe(id);
  expect((await list({ status: 'ACTIVE', page: 2 })).goals).toHaveLength(1);
  expect(await list({ page: 3 })).toMatchObject({ goals: [], pagination: { totalRecords: 12, totalPages: 2 } });
  expect((await list({ search: "' OR true --" })).goals).toEqual([]);
  for (const q of [{ sortBy: 'name;--' }, { limit: 5 }, { page: 99999 }, { search: 'a'.repeat(101) },
    { status: 'OTHER' }, { includeArchived: 'yes' }, { sortOrder: 'down' }, { userId: a.userId }]) {
    await a.get().query(q).expect(400);
  }
  expect((await a.summary()).totalGoals).toBe(12);
});

test('weighted totals, historical cash flow, shortfall and ledger preservation', async () => {
  const a = await member();
  expect(await a.summary()).toMatchObject({ overallProgress: '0.00', totalRecordedSavings: '0.00', totalGoals: 0 });
  const { userId } = a;
  const record = async (type: 'INCOME' | 'EXPENSE', amount: string, date = '2020-02-01') => {
    const c = await prisma.category.create({ data: { userId, name: randomUUID(), type } });
    return prisma.transaction.create({ data: { userId, categoryId: c.id, type, amount,
      transactionDate: new Date(date), description: 'Fixture' } });
  };
  await record('INCOME','1000000');
  await record('EXPENSE','400000');
  await record('INCOME','1000000','2099-01-01');
  const first = await a.create({ targetAmount: '1000000' });
  const second = await a.create({ targetAmount: '200000' });
  const third = await a.create({ targetAmount: '400000' });
  await a.ledger(first.id, '200000');
  await a.ledger(first.id, '100000');
  await a.ledger(first.id, '50000', 'WITHDRAWAL');
  await a.ledger(second.id, '200000');
  await a.patch(first.id + '/pause').expect(200);
  await prisma.financialGoal.update({ where: { id: third.id }, data: { targetDate: new Date('2020-02-01') } });
  const history = () => prisma.goalContribution.findMany({ where: { userId }, orderBy: { id: 'asc' } });
  const before = await history();
  expect(await a.summary()).toMatchObject({ currency: 'INR', totalGoals: 3, completedGoals: 1, pausedGoals: 1,
    activeGoals: 0, overdueGoals: 1, totalTargetAmount: '1600000.00', totalAllocatedSavings: '450000.00',
    totalRecordedSavings: '600000.00', totalRemainingAmount: '1150000.00', overallProgress: '28.13',
    unallocatedSavings: '150000.00', allocationShortfall: '0.00' });
  await record('EXPENSE','200000');
  expect(await a.summary()).toMatchObject({ totalRecordedSavings: '400000.00', totalAllocatedSavings: '450000.00',
    unallocatedSavings: '0.00', allocationShortfall: '50000.00' });
  await record('EXPENSE','500000');
  expect(await a.summary()).toMatchObject({ totalRecordedSavings: '-100000.00', allocationShortfall: '450000.00' });
  expect(await history()).toEqual(before);
  expect((await (await member()).summary()).totalRecordedSavings).toBe('0.00');
});

test('negative net ledger produces a controlled error without database details', async () => {
  const a = await member();
  const { id } = await a.create();
  await a.ledger(id,'1','WITHDRAWAL');
  for (const path of ['', '/' + id, '/summary']) {
    const result = await a.get(path).expect(409);
    expect(result.body).toEqual({ status: 'error', message: 'Inconsistent goal ledger. Reconciliation required.' });
  }
});

test('target change observes committed ledger after user lock', async () => {
  const a = await member();
  const { id } = await a.create();
  let signal!: () => void;
  const locked = new Promise<void>(resolve => { signal = resolve; });
  const write = withFinancialLock(a.userId, async tx => {
    signal();
    await tx.$executeRaw`SELECT pg_sleep(0.2)`;
    await tx.goalContribution.create({ data: { userId: a.userId, goalId: id, type: 'CONTRIBUTION',
      contributionDate: new Date('2020-01-01'), amount: '70' } });
  });
  await locked;
  await Promise.all([write, a.patch(id, { targetAmount: '60' }).expect(409)]);
});
