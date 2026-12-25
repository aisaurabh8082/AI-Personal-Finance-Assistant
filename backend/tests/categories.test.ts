import './guard.cjs';
import { randomUUID } from 'node:crypto';
import { afterAll, expect, test, vi } from 'vitest';
import bcrypt from 'bcrypt';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { signAccessToken } from '../src/services/access-token';
import { registerUser } from '../src/services/auth.service';
import * as defaults from '../src/services/default-categories';
import { backfill } from '../src/services/backfill';

afterAll(() => prisma.$disconnect());
const registration = () => ({ fullName: 'Test Member', mobile: '9876543210', email: randomUUID() + '@example.test',
  password: 'Example123!', confirmPassword: 'Example123!', acceptTerms: true as const });
const account = (passwordHash = 'unused') => prisma.user.create({ data: { fullName: 'Test', mobile: '9876543210',
  email: randomUUID() + '@example.test', passwordHash, termsAcceptedAt: new Date() } });
const url = '/api/categories';
function api(id: string) {
  const headers = { Cookie: 'accessToken=' + signAccessToken(id), Origin: process.env.FRONTEND_ORIGIN! };
  return {
    get: (query = '') => request(app).get(url + query).set(headers),
    post: (body: object) => request(app).post(url).set(headers).send(body),
    patch: (path: string, body = {}) => request(app).patch(url + '/' + path).set(headers).send(body),
  };
}

test('registration commits all defaults or rolls back', async () => {
  const user = await registerUser(registration());
  expect(await prisma.category.count({ where: { userId: user.id } })).toBe(18);
  expect((await api(user.id).get('?type=EXPENSE')).body.data.categories).toHaveLength(12);
  expect((await api(user.id).get('?type=INCOME')).body.data.categories).toHaveLength(6);
  const input = registration();
  const spy = vi.spyOn(defaults, 'initializeDefaultCategories').mockRejectedValueOnce(Error('failed'));
  try {
    await expect(registerUser(input)).rejects.toThrow('failed');
    expect(await prisma.user.findUnique({ where: { email: input.email } })).toBeNull();
  } finally { spy.mockRestore(); }
});

test('dry run, concurrent backfill and rename preservation', async () => {
  const { id } = await account();
  expect((await backfill(false, id)).created).toBe(0);
  expect((await api(id).get()).body.data.categories).toEqual([]);
  const results = await Promise.all([backfill(true, id), backfill(true, id)]);
  expect(results[0].created + results[1].created).toBe(18);
  await prisma.category.updateMany({ where: { userId: id, name: 'Salary' }, data: { name: 'Pay', isArchived: true } });
  expect((await defaults.initializeDefaultCategories(prisma, id)).count).toBe(0);
  expect((await api(id).get('?type=INCOME')).body.data.categories).toHaveLength(5);
  expect((await api(id).get('?includeArchived=true')).body.data.categories).toHaveLength(18);
});

test('authenticated writes, validation, uniqueness, ownership and archive history', async () => {
  const { id } = await account();
  const owner = api(id);
  const other = api((await account()).id);
  await request(app).get(url).expect(401);
  await api(randomUUID()).get().expect(401);
  for (const suffix of ['', '/archive', '/restore']) {
    await request(app).patch(url + '/' + randomUUID() + suffix).set('Origin', process.env.FRONTEND_ORIGIN!).send({}).expect(401);
  }
  await request(app).post(url).set('Origin', process.env.FRONTEND_ORIGIN!).send({}).expect(401);
  await owner.get('?type=BAD').expect(400);
  await owner.get('?includeArchived=1').expect(400);
  const data = { name: '  My   Home ', type: 'EXPENSE', color: '#123456', icon: 'home' };
  for (const invalid of [{ name: 'a' }, { type: 'bad' }, { color: 'red' }, { icon: 'invalid' }, { userId: id }])
    await owner.post({ ...data, ...invalid }).expect(400);
  const attempts = await Promise.all([owner.post(data), owner.post(data)]);
  expect(attempts.map(r => r.status).sort()).toEqual([201, 409]);
  expect((await backfill(true, id)).reviewRequired).toBe(1);
  const category = attempts.find(r => r.status === 201)!.body.data.category;
  expect(category.name).toBe('My Home');
  await owner.post({ ...data, name: 'MY HOME' }).expect(409);
  const second = await owner.post({ ...data, name: 'Office' }).expect(201);
  await owner.patch(second.body.data.category.id, { name: 'my home' }).expect(409);
  await owner.patch('invalid', { name: 'Test' }).expect(400);
  await owner.patch(category.id, { type: 'INCOME' }).expect(400);
  await owner.patch(category.id, { userId: id }).expect(400);
  await other.patch(category.id, { name: 'Test' }).expect(404);
  expect((await other.get()).body.data.categories).toEqual([]);
  await owner.patch(category.id, { name: 'Housing' }).expect(200);
  const row = await prisma.transaction.create({ data: { userId: id, categoryId: category.id, type: 'EXPENSE',
    amount: '1.00', transactionDate: new Date(), description: 'Test' } });
  for (const action of ['archive', 'restore']) {
    const path = category.id + '/' + action;
    await other.patch(path).expect(404);
    for (let i = 0; i < 2; i++) await owner.patch(path).expect(200);
    expect((await owner.get()).body.data.categories).toHaveLength(action === 'archive' ? 1 : 2);
    expect((await owner.get('?includeArchived=true')).body.data.categories).toHaveLength(2);
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: row.id } })).categoryId).toBe(category.id);
  }
});

test('only verified login upgrades legacy accounts, once under contention', async () => {
  const { password } = registration();
  const hash = await bcrypt.hash(password, 4);
  const { id, email } = await account(hash);
  const other = await account(hash);
  const login = (address: string, secret = password) => request(app).post('/api/auth/login')
    .set('Origin', process.env.FRONTEND_ORIGIN!).send({ email: address, password: secret });
  await login(email, 'Incorrect123!').expect(401);
  expect(await prisma.category.count({ where: { userId: id } })).toBe(0);
  const [first] = await Promise.all([login(email).expect(200), login(email).expect(200)]);
  const response = await request(app).get(url).set('Cookie', first.headers['set-cookie'][0].split(';')[0]).expect(200);
  expect(response.body.data.categories).toHaveLength(18);
  expect((await api(other.id).get()).body.data.categories).toEqual([]);
  await prisma.category.updateMany({ where: { userId: id, name: 'Salary' }, data: { name: 'Pay', isArchived: true } });
  await login(email).expect(200);
  expect((await api(id).get('?type=INCOME')).body.data.categories).toHaveLength(5);
  expect((await api(id).get('?includeArchived=true')).body.data.categories).toHaveLength(18);

  const archived = await prisma.category.create({ data: { userId: other.id, name: 'sALary', type: 'INCOME',
    isArchived: true, color: '#123456', icon: 'wallet' } });
  const custom = await prisma.category.create({ data: { userId: other.id, name: 'Pets', type: 'EXPENSE' } });
  await login(other.email).expect(200);
  expect((await api(other.id).get('?type=INCOME')).body.data.categories).toHaveLength(5);
  expect((await api(other.id).get('?includeArchived=true')).body.data.categories).toHaveLength(19);
  for (const row of [archived, custom])
    expect(await prisma.category.findUnique({ where: { id: row.id } })).toEqual(row);
});
