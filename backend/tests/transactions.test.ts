import './guard.cjs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, expect, test, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { config } from '../src/config/env';
import { signAccessToken } from '../src/services/access-token';
import { currentDate, currentMonth } from '../src/utils/month';

afterAll(() => prisma.$disconnect());
const url = '/api/transactions';
const month = '2024-02';
const origin = process.env.FRONTEND_ORIGIN!;
async function fixture() {
  const { id: userId } = await prisma.user.create({ data: { fullName: 'Test Member', email: randomUUID() + '@example.test',
    mobile: '9876543210', passwordHash: 'unused', termsAcceptedAt: new Date() } });
  const category = (name: string, type: 'INCOME' | 'EXPENSE') => prisma.category.create({ data: { userId, name, type } });
  const expense = await category('Tickets', 'EXPENSE');
  const income = await category('Pay', 'INCOME');
  const other = await category('Food', 'EXPENSE');
  const headers = { Cookie: 'accessToken=' + signAccessToken(userId), Origin: origin };
  const input = { type: 'EXPENSE', amount: '10.01', description: ' Ticket ', categoryId: expense.id, transactionDate: '2024-02-29' };
  const pay = { ...input, type: 'INCOME', categoryId: income.id, amount: '100.10', transactionDate: '2024-02-01' };
  return {
    userId, expense, income, other, input, pay,
    get: (path = '') => request(app).get(url + path).set(headers),
    post: (body: object) => request(app).post(url).set(headers).send(body),
    patch: (id: string, body: object) => request(app).patch(url + '/' + id).set(headers).send(body),
    delete: (id: string) => request(app).delete(url + '/' + id).set(headers).send({}),
    dashboard: (selected = month) => request(app).get('/api/dashboard?month=' + selected).set(headers).expect(200).then(r => r.body.data),
    summary: (selected = month) => request(app).get(url + '/summary?month=' + selected).set(headers).expect(200).then(r => r.body.data),
  };
}

test('strict fields, exact magnitude, precision and calendar dates', async () => {
  const a = await fixture();
  for (const amount of [1, '', '0', '0.00', '-1', '+1', '1e2', 'NaN', 'Infinity', '1.', '1.001', '1000000000000', ' 1'])
    await a.post({ ...a.input, amount }).expect(400);
  for (const key of Object.keys(a.input)) await a.post({ ...a.input, [key]: undefined }).expect(400);
  for (const fields of [{ userId: a.userId }, { type: 'DEBIT' }, { description: ' ' }, { description: 'x'.repeat(151) },
    { notes: 'x'.repeat(501) }, { categoryId: 'bad' }, { categoryId: randomUUID() }, { categoryId: a.income.id }])
    await a.post({ ...a.input, ...fields }).expect(400);
  for (const transactionDate of ['2024-2-01', '2023-02-29', '2024-04-31', '0000-01-01', '9999-01-01', '2024-01-01T00:00Z'])
    await a.post({ ...a.input, transactionDate }).expect(400);
  expect(currentDate(new Date('2024-02-29T18:30:00Z'))).toBe('2024-03-01');
  const res = await a.post({ ...a.input, amount: '999999999999.99' }).expect(201);
  const row = res.body.data.transaction;
  const persisted = await prisma.transaction.findUniqueOrThrow({ where: { id: row.id } });
  expect(persisted.userId).toBe(a.userId);
  expect(persisted.categoryId).toBe(a.expense.id);
  expect(persisted.amount.toFixed(2)).toBe('999999999999.99');
  expect(row).toMatchObject({ amount: '999999999999.99', description: 'Ticket', transactionDate: '2024-02-29',
    category: { id: a.expense.id, name: 'Tickets', type: 'EXPENSE', icon: null, color: null, isArchived: false } });
  expect(JSON.stringify(row)).not.toContain('userId');
  expect((await a.get('/' + row.id).expect(200)).body.data.transaction).toEqual(row);
});

test('month defaults, invalid queries, zero totals, leap boundaries and negative cash flow', async () => {
  const a = await fixture();
  expect((await a.get().expect(200)).body.data).toMatchObject({ month: currentMonth(), transactions: [] });
  expect((await a.get('/summary')).body.data.month).toBe(currentMonth());
  expect(await a.summary()).toEqual({ month, currency: 'INR', totalIncome: '0.00', totalExpenses: '0.00', netCashFlow: '0.00', transactionCount: 0 });
  for (const query of ['month=2024-13', 'month=9999-01', 'month=2024-1', 'month=2024-01&month=2024-02', 'limit=51']) {
    await a.get('?' + query).expect(400);
    await a.get('/summary?' + query).expect(400);
  }
  for (const transactionDate of ['2024-01-31', '2024-02-01', '2024-02-29', '2024-03-01'])
    await a.post({ ...a.input, transactionDate }).expect(201);
  expect(await a.summary()).toMatchObject({ netCashFlow: '-20.02', transactionCount: 2 });
  const rows = (await a.get('?month=' + month)).body.data.transactions;
  expect(rows.map((r: { transactionDate: string }) => r.transactionDate)).toEqual(['2024-02-29', '2024-02-01']);
});

test('127 tied transactions have no omissions or overlaps at any supported page size', async () => {
  const a = await fixture();
  const ids = Array.from({ length: 127 }, () => randomUUID());
  await prisma.transaction.createMany({ data: ids.map((id, i) => ({
    ...a.input, type: 'EXPENSE' as const, id, userId: a.userId, amount: '0.01',
    categoryId: i % 2 ? a.expense.id : a.other.id,
    transactionDate: new Date('2024-02-01'), createdAt: new Date('2024-02-02'),
  })) });
  const expected = [...ids].sort().reverse();
  const result = (await a.get('?month=' + month).expect(200)).body.data;
  expect(result.pagination).toEqual({ currentPage: 1, pageSize: 10, totalRecords: 127, totalPages: 13, hasNextPage: true, hasPreviousPage: false });
  expect(result.transactions.map((r: { id: string }) => r.id)).toEqual(expected.slice(0, 10));
  for (const [limit, pages] of [[10,13], [25,6], [50,3]] as const) {
    const seen: string[] = [];
    const query = '?month=' + month + '&sortBy=amount&limit=' + limit + '&page=';
    for (let page = 1; page <= pages; page++) {
      const data = (await a.get(query + page).expect(200)).body.data;
      expect(data.pagination).toEqual({ currentPage: page, pageSize: limit, totalRecords: 127,
        totalPages: pages, hasNextPage: page < pages, hasPreviousPage: page > 1 });
      expect(data.transactions).toHaveLength(Math.min(limit, 127 - seen.length));
      seen.push(...data.transactions.map((r: { id: string }) => r.id));
    }
    expect(seen).toEqual(expected);
    expect((await a.get(query + (pages + 1)).expect(200)).body.data.transactions).toEqual([]);
  }
  const filtered = (await a.get('?month=' + month + '&categoryId=' + a.other.id + '&page=2&limit=50').expect(200)).body.data;
  expect(filtered.pagination.totalRecords).toBe(64);
  expect(filtered.transactions.map((r: { id: string }) => r.id)).toEqual(ids.filter((_, i) => !(i % 2)).sort().reverse().slice(50));
  expect(await a.summary()).toMatchObject({ totalExpenses: '1.27', transactionCount: 127 });

  // Count statements only. Do not emit query text or parameter values.
  const spy = vi.spyOn(pg.Client.prototype, 'query');
  try {
    for (const size of [10, 50]) {
      spy.mockClear();
      const start = performance.now();
      await a.get('?month=' + month + '&search=ick&limit=' + size).expect(200);
      const statements = spy.mock.calls.map(([query]) => typeof query === 'string' ? query : query.text);
      const reads = statements.filter(sql => /^SELECT/i.test(sql));
      console.info('Page size', size, 'SELECT count', reads.length, 'elapsed ms', Math.round(performance.now() - start));
      expect(reads.length).toBeLessThanOrEqual(4);
      expect(reads.some(sql => /ILIKE/i.test(sql) && /LIMIT/i.test(sql) && !sql.includes('ick'))).toBe(true);
    }
  } finally { spy.mockRestore(); }
});

test('partial edits preserve unchanged archived assignments and validate resulting state', async () => {
  const a = await fixture();
  const { id } = (await a.post(a.input).expect(201)).body.data.transaction;
  await prisma.category.update({ where: { id: a.expense.id }, data: { isArchived: true } });
  await a.post(a.input).expect(400);
  expect((await a.get('?month=' + month)).body.data.transactions[0].category.isArchived).toBe(true);
  const changed = await a.patch(id, { description: ' Updated ', notes: 'note', amount: '0.01', transactionDate: '2024-02-15' }).expect(200);
  expect(changed.body.data.transaction).toMatchObject({ description: 'Updated', notes: 'note', amount: '0.01',
    transactionDate: '2024-02-15', categoryId: a.expense.id });
  expect((await a.patch(id, { notes: null }).expect(200)).body.data.transaction.notes).toBeNull();
  for (const fields of [{}, { id }, { userId: a.userId }, { createdAt: 'yesterday' }, { type: 'INCOME' },
    { categoryId: a.income.id }, { amount: '0.001' }, { transactionDate: '9999-01-01' }])
    await a.patch(id, fields).expect(400);
  await a.patch(id, { categoryId: a.other.id }).expect(200);
  await a.patch(id, { categoryId: a.expense.id }).expect(400);
  const moved = await a.patch(id, { type: 'INCOME', categoryId: a.income.id }).expect(200);
  expect(moved.body.data.transaction).toMatchObject({ type: 'INCOME', amount: '0.01', categoryId: a.income.id });
});

test('ownership, indistinguishable missing IDs and permanent scoped deletion', async () => {
  const a = await fixture();
  const b = await fixture();
  const { id } = (await a.post(a.input)).body.data.transaction;
  await b.post(a.input).expect(400);
  await a.patch(id, { categoryId: b.expense.id }).expect(400);
  expect((await b.get('?month=' + month)).body.data.transactions).toEqual([]);
  expect((await b.summary()).transactionCount).toBe(0);
  const missing = await b.get('/' + randomUUID()).expect(404);
  expect((await b.get('/' + id).expect(404)).body).toEqual(missing.body);
  await b.patch(id, { amount: '4' }).expect(404);
  await b.delete(id).expect(404);
  await a.get('/invalid').expect(400);
  await a.patch('invalid', { notes: 'a' }).expect(400);
  await a.delete('invalid').expect(400);
  await a.post(a.pay).expect(201);
  await a.delete(id).expect(200);
  await a.delete(id).expect(404);
  expect(await prisma.transaction.findUnique({ where: { id } })).toBeNull();
  expect(await prisma.category.findUnique({ where: { id: a.expense.id } })).toBeTruthy();
  expect(await a.summary()).toMatchObject({ transactionCount: 1, totalIncome: '100.10' });
});

test('cookie verification, no-store and write origin checks', async () => {
  const a = await fixture();
  const expired = jwt.sign({}, config.jwtSecret, { subject: a.userId, issuer: config.jwtIssuer, audience: config.jwtAudience, expiresIn: -1 });
  const { id } = (await a.post(a.input).expect(201)).body.data.transaction;
  for (const token of ['', 'invalid', expired]) {
    for (const path of ['', '/summary', '/' + id]) {
      const read = request(app).get(url + path);
      if (token) read.set('Cookie', 'accessToken=' + token);
      await read.expect(401);
    }
    for (const method of ['post', 'patch', 'delete'] as const) {
      const path = method === 'post' ? url : url + '/' + id;
      const write = request(app)[method](path).set('Origin', origin);
      if (token) write.set('Cookie', 'accessToken=' + token);
      await write.send({}).expect(401);
    }
  }
  for (const method of ['post', 'patch', 'delete'] as const) {
    const path = method === 'post' ? url : url + '/' + id;
    await request(app)[method](path).set('Origin', 'https://untrusted.example')
      .set('Cookie', 'accessToken=' + signAccessToken(a.userId)).send({}).expect(403);
  }
  for (const path of ['', '/summary', '/' + id]) await a.get(path).expect(200).expect('Cache-Control', 'no-store');
});

test('a concurrent archive prevents assignment after its commit', async () => {
  const a = await fixture();
  let pending!: Promise<number>;
  await prisma.$transaction(async tx => {
    await tx.category.update({ where: { id: a.expense.id }, data: { isArchived: true } });
    pending = a.post(a.input).then(res => res.status);
    // Release only once the assignment is actually waiting on this archive.
    await vi.waitFor(async () => {
      const [state] = await tx.$queryRaw<{ waiting: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM pg_locks
          WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS waiting`;
      expect(state.waiting).toBe(true);
    }, { timeout: 3500 });
  });
  expect(await pending).toBe(400);
  expect((await a.summary()).transactionCount).toBe(0);
});

test('dashboard tracks changes, spending, six months and all-history balance', async () => {
  const a = await fixture();
  await a.post({ ...a.pay, amount: '5', transactionDate: '2020-01-01' }).expect(201);
  await a.post(a.pay).expect(201);
  const { id } = (await a.post(a.input).expect(201)).body.data.transaction;
  expect(await a.summary()).toMatchObject({ totalIncome: '100.10', totalExpenses: '10.01', netCashFlow: '90.09', transactionCount: 2 });
  const initial = await a.dashboard();
  expect(initial.summary.totalBalance).toBe('95.09');
  expect(initial.recentTransactions[0].id).toBe(id);
  await a.patch(id, { amount: '20.02' }).expect(200);
  const changed = await a.dashboard();
  expect(changed.summary.totalBalance).toBe('85.08');
  expect(changed.cashFlow).toHaveLength(6);
  expect(changed.cashFlow[5]).toEqual({ month, income: '100.10', expenses: '20.02' });
  expect(changed.spendingBreakdown[0]).toMatchObject({ category: { id: a.expense.id }, amount: '20.02' });
  await a.delete(id).expect(200);
  const final = await a.dashboard();
  expect(final.summary.totalBalance).toBe('105.10');
  expect(final.spendingBreakdown).toEqual([]);
  expect(final.cashFlow[5].expenses).toBe('0.00');
});

test('rejects invalid filters, unsupported sorting and unsafe offsets', async () => {
  const a = await fixture();
  for (const query of ['page=0', 'page=-1', 'page=2.5', 'page=1e2', 'page=01', 'page=10002', 'page=999999999999999999',
    'limit=20', 'limit=0', 'page=1&page=2', 'sortBy=userId', 'sortOrder=up', 'type=ALL', 'categoryId=x', 'unknown=1',
    'search=' + 'x'.repeat(151), 'minAmount=-1', 'maxAmount=1000000000000', 'maxAmount=1.234', 'minAmount=1e2',
    'minAmount=9.01&maxAmount=9', 'month=2024-02&startDate=2024-02-01&endDate=2024-02-02',
    'startDate=2023-02-29&endDate=2023-03-01', 'startDate=2024-01-01', 'endDate=2024-02-29',
    'startDate=2024-02-02&endDate=2024-02-01', 'startDate=2024-01-01&endDate=9999-01-01'])
    await a.get('?' + query).expect(400);
  await a.get('/summary?search=test').expect(400);
});

test('literal search combines with archived owner, date, direction and exact positive amount', async () => {
  const a = await fixture();
  const b = await fixture();
  const description = 'Fee 5%_A\\B';
  await a.post({ ...a.input, description }).expect(201);
  await b.post({ ...b.input, description }).expect(201);
  await a.post({ ...a.input, description: 'Fee 50XAAB', amount: '10.02' }).expect(201);
  await a.post(a.pay).expect(201);
  await prisma.category.update({ where: { id: a.expense.id }, data: { isArchived: true } });
  const base = '?month=2024-02&';
  for (const term of ['%', '_', '\\', '  fEE 5%_a  ']) {
    const data = (await a.get(base + 'search=' + encodeURIComponent(term)).expect(200)).body.data;
    expect(data.pagination.totalRecords).toBe(1);
    expect(data.transactions[0].description).toBe(description);
  }
  const combined = 'type=EXPENSE&search=fee&minAmount=10.01&maxAmount=10.01&categoryId=' + a.expense.id;
  const rows = (await a.get(base + combined).expect(200)).body.data.transactions;
  expect(rows).toHaveLength(1);
  expect(rows[0].category.isArchived).toBe(true);
  await a.get(base + 'type=INCOME&categoryId=' + a.expense.id).expect(400);
  await a.get(base + 'categoryId=' + b.expense.id).expect(400);
  expect((await a.get(base + 'search=absent')).body.data.pagination).toMatchObject({ totalRecords: 0, totalPages: 0 });
  expect((await a.get(base + 'minAmount=0&type=INCOME')).body.data.pagination.totalRecords).toBe(1);
  expect((await a.summary()).transactionCount).toBe(3);
});

test('inclusive year transition, independent period summary and four sort orders', async () => {
  const a = await fixture();
  for (const [transactionDate, amount] of [['2023-12-30','1'], ['2023-12-31','8'], ['2024-01-01','3'], ['2024-01-02','9']])
    await a.post({ ...a.input, amount, transactionDate }).expect(201);
  const range = '?startDate=2023-12-31&endDate=2024-01-01';
  for (const [sort, first] of [['transactionDate&sortOrder=desc','3.00'], ['transactionDate&sortOrder=asc','8.00'],
    ['amount&sortOrder=asc','3.00'], ['amount&sortOrder=desc','8.00']]) {
    const data = (await a.get(range + '&sortBy=' + sort).expect(200)).body.data;
    expect(data.transactions).toHaveLength(2);
    expect(data.transactions[0].amount).toBe(first);
  }
  expect((await a.get('/summary' + range).expect(200)).body.data).toMatchObject({
    startDate: '2023-12-31', endDate: '2024-01-01', totalExpenses: '11.00', transactionCount: 2,
  });
});

test('ten exact ledger entries reconcile the dashboard, range and monthly summaries', async () => {
  const a = await fixture();
  const entries = [
    ['Monthly salary', '120000.00'], ['Freelance project', '25000.00'],
    ['Housing', '15000.00'], ['Groceries', '4500.50'], ['Transport', '1800.00'], ['Shopping', '3500.00'],
    ['Utilities', '2100.00'], ['Healthcare', '2500.00'], ['Food and Dining', '1200.00'], ['Education', '1999.00'],
  ] as const;
  for (const [i, [description, amount]] of entries.entries()) {
    const type = i < 2 ? 'INCOME' : 'EXPENSE';
    const category = await prisma.category.create({ data: { userId: a.userId, type, name: description } });
    await a.post({ ...a.input, categoryId: category.id, type, description, amount }).expect(201);
  }
  const expected = { totalIncome: '145000.00', totalExpenses: '32599.50', netCashFlow: '112400.50', transactionCount: 10 };
  const result = await a.dashboard();
  expect(result.summary).toEqual({ totalBalance: '112400.50', openingBalance: '0.00', closingBalance: '112400.50', monthlyIncome: '145000.00',
    monthlyExpenses: '32599.50', netSavings: '112400.50', savingsRate: '77.52' });
  expect(result.spendingBreakdown).toHaveLength(8);
  expect(result.cashFlow[5]).toEqual({ month, income: '145000.00', expenses: '32599.50' });
  const range = '?startDate=2024-02-29&endDate=2024-02-29';
  const match = await a.get(range + '&search=food%20AND&type=EXPENSE&minAmount=1200&maxAmount=1200.00').expect(200);
  expect(match.body.data.pagination.totalRecords).toBe(1);
  expect((await a.get('/summary' + range)).body.data).toMatchObject(expected);
  expect(await a.summary()).toMatchObject(expected);
});

test('category reassignment, direction change and month move reconcile historical windows', async () => {
  const a = await fixture();
  const { id } = (await a.post(a.input).expect(201)).body.data.transaction;
  await a.patch(id, { categoryId: a.other.id }).expect(200);
  expect((await a.dashboard()).spendingBreakdown).toEqual([expect.objectContaining({
    category: expect.objectContaining({ id: a.other.id }), amount: '10.01',
  })]);
  await a.patch(id, { type: 'INCOME', categoryId: a.income.id }).expect(200);
  const income = await a.dashboard();
  expect(income.spendingBreakdown).toEqual([]);
  expect(income.summary).toMatchObject({ monthlyIncome: '10.01', savingsRate: '100.00' });
  await a.patch(id, { transactionDate: '2024-01-31' }).expect(200);
  const moved = await a.dashboard();
  expect(moved.summary).toMatchObject({ totalBalance: '10.01', monthlyIncome: '0.00', savingsRate: null });
  expect(moved.cashFlow[4]).toEqual({ month: '2024-01', income: '10.01', expenses: '0.00' });
  expect(moved.recentTransactions).toEqual([]);
  expect((await a.get('/summary?month=2024-01')).body.data.netCashFlow).toBe('10.01');
  expect((await a.summary()).transactionCount).toBe(0);
});

test('database failures use safe responses and logs', async () => {
  const a = await fixture();
  const secret = randomUUID();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const db = vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(Error(secret));
  try {
    const response = await a.get('?search=' + secret).expect(500);
    expect(response.body).toEqual({ status: 'error', message: 'Internal server error' });
    expect(log.mock.calls).toEqual([['Unexpected server error']]);
  } finally { db.mockRestore(); log.mockRestore(); }
});

test('carry forward across years follows historical edits, moves and deletions', async () => {
  const a = await fixture();
  const nov = '2023-11', dec = '2023-12', jan = '2024-01';
  async function check(key: string, openingBalance: string, closingBalance: string, netSavings: string) {
    const { summary } = await a.dashboard(key);
    expect(summary).toMatchObject({ openingBalance, closingBalance, netSavings });
    expect(await a.summary(key)).toMatchObject({
      totalIncome: summary.monthlyIncome, totalExpenses: summary.monthlyExpenses, netCashFlow: netSavings,
    });
    return summary;
  }
  await a.post({ ...a.pay, transactionDate: nov + '-01', amount: '50000.00' }).expect(201);
  const expense = await a.post({ ...a.input, transactionDate: nov + '-30', amount: '20000.00' }).expect(201);
  const id = expense.body.data.transaction.id;
  await check(nov, '0.00', '30000.00', '30000.00');
  await a.post({ ...a.pay, transactionDate: dec + '-01', amount: '60000.00' }).expect(201);
  await a.post({ ...a.input, transactionDate: dec + '-31', amount: '25000.00' }).expect(201);
  expect(await check(nov, '0.00', '30000.00', '30000.00')).toMatchObject({
    monthlyIncome: '50000.00', monthlyExpenses: '20000.00', totalBalance: '65000.00',
  });
  expect(await check(dec, '30000.00', '65000.00', '35000.00')).toMatchObject({
    monthlyIncome: '60000.00', monthlyExpenses: '25000.00',
  });
  await check(jan, '65000.00', '65000.00', '0.00');
  await a.patch(id, { amount: '85000.01' }).expect(200);
  await check(nov, '0.00', '-35000.01', '-35000.01');
  await check(dec, '-35000.01', '-0.01', '35000.00');
  await check(jan, '-0.01', '-0.01', '0.00');
  await a.patch(id, { transactionDate: jan + '-01' }).expect(200);
  await check(nov, '0.00', '50000.00', '50000.00');
  await check(dec, '50000.00', '85000.00', '35000.00');
  await check(jan, '85000.00', '-0.01', '-85000.01');
  await a.delete(id).expect(200);
  await check(jan, '85000.00', '85000.00', '0.00');
  await check(month, '85000.00', '85000.00', '0.00');
});
