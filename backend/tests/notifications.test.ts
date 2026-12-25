import './guard.cjs';
import { randomUUID } from 'node:crypto';
import { afterAll, expect, test } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { signAccessToken } from '../src/services/access-token';
import { registerUser } from '../src/services/auth.service';

afterAll(() => prisma.$disconnect());
const path = '/api/settings/notifications';
const origin = process.env.FRONTEND_ORIGIN!;
const defaults = {
  goalMilestoneNotificationsEnabled: true,
  goalMilestoneSoundEnabled: true,
  goalDeadlineNotificationsEnabled: true,
  goalDeadlineSoundEnabled: false,
  goalShortfallNotificationsEnabled: true, soundEnabled: false, warningSoundEnabled: true, criticalSoundEnabled: true, toastEnabled: true, volume: 60 };
async function account(register = false) {
  const input = { email: randomUUID() + '@example.test', mobile: '9876543210', fullName: 'Test Member' };
  const { id } = register ? await registerUser({ ...input, password: 'Example123!', confirmPassword: 'Example123!', acceptTerms: true })
    : await prisma.user.create({ data: { ...input, passwordHash: 'unused', termsAcceptedAt: new Date() } });
  const headers = { Origin: origin, Cookie: 'accessToken=' + signAccessToken(id) };
  return { id, headers, get: () => request(app).get(path).set(headers).expect(200).expect('Cache-Control', 'no-store')
    .then(r => r.body.data.preferences), patch: (body: object) => request(app).patch(path).set(headers).send(body) };
}

test('new and existing accounts read defaults without writes and retain isolated changes', async () => {
  const a = await account(true);
  const b = await account();
  for (const user of [a,b]) {
    expect(await user.get()).toEqual(defaults);
    expect(await prisma.notificationPreference.count({ where: { userId: user.id } })).toBe(0);
  }
  const changes = { goalDeadlineSoundEnabled: true, goalShortfallNotificationsEnabled: false, volume: 0, soundEnabled: true, criticalSoundEnabled: false };
  expect((await a.patch(changes).expect(200)).body.data.preferences).toEqual({ ...defaults, ...changes });
  await a.patch({ volume: 100, warningSoundEnabled: false, toastEnabled: false }).expect(200);
  expect(await a.get()).toEqual({ ...defaults, ...changes, volume: 100, warningSoundEnabled: false, toastEnabled: false });
  expect(await b.get()).toEqual(defaults);
});

test('concurrent initial patches preserve omitted fields and database constraints', async () => {
  const a = await account();
  await Promise.all([a.patch({ volume: 40 }).expect(200), a.patch({ soundEnabled: true }).expect(200)]);
  expect(await a.get()).toEqual({ ...defaults, volume: 40, soundEnabled: true });
  const userId = a.id;
  await expect(prisma.notificationPreference.create({ data: { userId } })).rejects.toMatchObject({ code: 'P2002' });
  for (const volume of [-1,101])
    await expect(prisma.notificationPreference.update({ where: { userId }, data: { volume } })).rejects.toThrow(/notification_preferences_volume_range/);
});

test('settings require authentication, trusted JSON and a strict partial payload', async () => {
  const a = await account();
  await request(app).get(path).expect(401);
  await request(app).patch(path).set('Origin', origin).send(defaults).expect(401);
  await request(app).patch(path).set(a.headers).set('Origin', 'https://invalid.test').send(defaults).expect(403);
  await request(app).patch(path).set(a.headers).send('text').expect(415);
  await request(app).get(path).set(a.headers).query({ userId: randomUUID() }).expect(400);
  for (const body of [{}, { volume: -1 }, { volume: 101 }, { volume: 0.5 }, { volume: '40' },
    { soundEnabled: 'false' }, { warningSoundEnabled: 1 }, { criticalSoundEnabled: null }, { toastEnabled: 'true' },
    { ...defaults, userId: randomUUID() }, { id: randomUUID() }, { extra: true }]) await a.patch(body).expect(400);
  expect(await a.get()).toEqual(defaults);
});
