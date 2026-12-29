import './guard.cjs';
import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import request from 'supertest';
import {
  ChatMessageRole, ChatMessageStatus,
} from '../src/generated/prisma/client';
import app from '../src/app';
import { config } from '../src/config/env';
import { readOpenAIConfig } from '../src/config/env';
import { prisma } from '../src/config/prisma';
import { chatConversationRepository } from '../src/repositories/chat-conversation.repository';
import { chatMessageRepository } from '../src/repositories/chat-message.repository';
import { signAccessToken } from '../src/services/access-token';

const userIds = [randomUUID(), randomUUID()];
const headers = userIds.map(userId => ({
  Cookie: 'accessToken=' + signAccessToken(userId),
  Origin: config.frontendOrigin,
}));
const base = '/api/chat';
const contentHash = (content: string) => createHmac('sha256', config.jwtSecret)
  .update('ai-chat-idempotency-v1\0').update(content).digest('hex');

beforeAll(async () => {
  await prisma.user.createMany({
    data: userIds.map((id, index) => ({
      id, fullName: `Synthetic Chat API ${index}`, email: `${id}@example.test`,
      mobile: '9876543210', passwordHash: 'synthetic-only', termsAcceptedAt: new Date(),
    })),
  });
});

beforeEach(async () => {
  await prisma.chatConversation.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.aIRequestRecord.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.aIPreference.deleteMany({ where: { userId: { in: userIds } } });
});

afterAll(async () => {
  try {
    await prisma.chatConversation.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.aIRequestRecord.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.aIPreference.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  } finally {
    await prisma.$disconnect();
  }
});

describe('authenticated chat API', () => {
  test('requires a session, applies no-store headers and keeps user histories isolated', async () => {
    await request(app).get(base + '/status').expect(401);
    const first = await request(app).post(base + '/conversations').set(headers[0]!)
      .send({}).expect('Cache-Control', 'no-store').expect(201);
    await request(app).post(base + '/conversations').set(headers[1]!).send({ title: 'Private' }).expect(201);
    const response = await request(app).get(base + '/conversations').set(headers[0]!).expect(200);
    expect(response.body.data).toMatchObject({
      total: 1, page: 1, pageSize: 20,
      items: [{ id: first.body.data.id, title: 'New conversation' }],
    });
    await request(app).get(base + '/conversations/' + first.body.data.id)
      .set(headers[1]!).expect(404);
    await request(app).patch(base + '/conversations/' + first.body.data.id)
      .set(headers[1]!).send({ title: 'Cross user' }).expect(404);
    await request(app).delete(base + '/conversations/' + first.body.data.id)
      .set(headers[1]!).send({}).expect(404);
  });

  test('searches and paginates conversation titles, normalizes rename, and cascades messages', async () => {
    const owner = headers[0]!;
    const records = await Promise.all([
      request(app).post(base + '/conversations').set(owner).send({ title: '  Monthly   budget ' }),
      request(app).post(base + '/conversations').set(owner).send({ title: 'Travel plan' }),
      request(app).post(base + '/conversations').set(owner).send({ title: 'Monthly savings' }),
    ]);
    records.forEach(response => expect(response.status).toBe(201));
    const searched = await request(app).get(base + '/conversations')
      .query({ search: ' monthly ', page: 1, pageSize: 1 }).set(owner).expect(200);
    expect(searched.body.data).toMatchObject({ total: 2, page: 1, pageSize: 1 });
    expect(['Monthly budget', 'Monthly savings']).toContain(searched.body.data.items[0].title);
    const all = await request(app).get(base + '/conversations')
      .query({ page: 1, pageSize: 2 }).set(owner).expect(200);
    const second = await request(app).get(base + '/conversations')
      .query({ page: 2, pageSize: 2 }).set(owner).expect(200);
    expect(all.body.data.total).toBe(3);
    expect(all.body.data.items).toHaveLength(2);
    expect(second.body.data.items).toHaveLength(1);
    const conversationId = records[0]!.body.data.id as string;
    const message = await chatMessageRepository.createUserMessage(
      userIds[0]!, conversationId, 'Synthetic retained message',
    );
    const renamed = await request(app).patch(base + '/conversations/' + conversationId)
      .set(owner).send({ title: '  Monthly    review ' }).expect(200);
    expect(renamed.body.data.title).toBe('Monthly review');
    await request(app).delete(base + '/conversations/' + conversationId).set(owner).send({}).expect(200);
    expect(await prisma.chatMessage.findUnique({ where: { id: message.id } })).toBeNull();
    await request(app).get(base + '/conversations').query({ pageSize: 0 }).set(owner).expect(400);
  });

  test('persists and revokes consent independently of history availability', async () => {
    const owner = headers[0]!;
    const initial = await request(app).get(base + '/status').set(owner).expect(200);
    expect(initial.body.data).toMatchObject({ consented: false, historyAvailable: true, connectivityVerified: false });
    const granted = await request(app).post(base + '/consent').set(owner).send({ accept: true }).expect(200);
    expect(granted.body.data).toMatchObject({ consented: true, consentAt: expect.any(String) });
    const revoked = await request(app).delete(base + '/consent').set(owner).send({}).expect(200);
    expect(revoked.body.data).toEqual({ consented: false, consentAt: null });
  });

  test('requires server-side consent before an enabled AI can admit a message', async () => {
    const original = config.openai;
    config.openai = readOpenAIConfig({
      OPENAI_ENABLED: 'true', OPENAI_API_KEY: 'synthetic-only',
      OPENAI_MODEL: 'gpt-4o-mini', OPENAI_MAX_OUTPUT_TOKENS: '1000',
    });
    try {
      const conversation = await request(app).post(base + '/conversations').set(headers[0]!)
        .send({}).expect(201);
      const response = await request(app).post(base + '/conversations/' + conversation.body.data.id + '/messages')
        .set(headers[0]!).send({ clientRequestId: randomUUID(), content: 'Synthetic question' }).expect(403);
      expect(response.body.code).toBe('AI_CHAT_CONSENT_REQUIRED');
      expect(await prisma.aIRequestRecord.count({ where: { userId: userIds[0], feature: 'chat' } })).toBe(0);
      expect(await prisma.chatMessage.count({ where: { conversationId: conversation.body.data.id } })).toBe(0);
      expect(process.env.BLOCK_OPENAI_NETWORK).toBe('1');
    } finally {
      config.openai = original;
    }
  });

  test('paginates messages deterministically and hides cross-user message access', async () => {
    const created = await request(app).post(base + '/conversations').set(headers[0]!).send({}).expect(201);
    const conversationId = created.body.data.id as string;
    await Promise.all(Array.from({ length: 5 }, (_, index) =>
      chatMessageRepository.createUserMessage(userIds[0]!, conversationId, `Synthetic ${index + 1}`)));
    const first = await request(app).get(base + '/conversations/' + conversationId + '/messages')
      .query({ page: 1, pageSize: 2 }).set(headers[0]!).expect(200);
    const second = await request(app).get(base + '/conversations/' + conversationId + '/messages')
      .query({ page: 2, pageSize: 2 }).set(headers[0]!).expect(200);
    expect(first.body.data.items.map((item: { sequence: number }) => item.sequence)).toEqual([1, 2]);
    expect(second.body.data.items.map((item: { sequence: number }) => item.sequence)).toEqual([3, 4]);
    expect(first.body.data.total).toBe(5);
    await request(app).get(base + '/conversations/' + conversationId + '/messages')
      .set(headers[1]!).expect(404);
  });

  test('validates message requests and scopes send attempts before checking AI availability', async () => {
    const conversation = await request(app).post(base + '/conversations').set(headers[0]!).send({}).expect(201);
    const id = conversation.body.data.id as string;
    const post = (owner: typeof headers[number], message: object) =>
      request(app).post(base + '/conversations/' + id + '/messages').set(owner).send(message);
    await post(headers[0]!, { clientRequestId: randomUUID(), content: '   ' }).expect(400);
    await post(headers[0]!, { clientRequestId: randomUUID(), content: 'x'.repeat(config.chatMessageMaxLength + 1) }).expect(400);
    await post(headers[0]!, { clientRequestId: 'not-a-uuid', content: 'Synthetic' }).expect(400);
    await post(headers[1]!, { clientRequestId: randomUUID(), content: 'Synthetic' }).expect(404);
    expect(await prisma.chatMessage.count({ where: { conversationId: id } })).toBe(0);
    expect(process.env.BLOCK_OPENAI_NETWORK).toBe('1');
  });

  test('sanitizes unexpected chat failures without logging supplied message data', async () => {
    const repository = vi.spyOn(chatConversationRepository, 'list')
      .mockRejectedValueOnce(new Error('Synthetic private message must not be logged'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await request(app).get(base + '/conversations').set(headers[0]!).expect(500);
      expect(response.body).toEqual({
        status: 'error', code: 'AI_INTERNAL_ERROR', message: 'The chat request could not be completed.',
      });
      expect(JSON.stringify(response.body)).not.toContain('Synthetic private message');
      expect(log).toHaveBeenCalledWith(JSON.stringify({
        event: 'chat_api_failure', errorCode: 'AI_INTERNAL_ERROR',
      }));
      expect(JSON.stringify(log.mock.calls)).not.toContain('Synthetic private message');
    } finally {
      repository.mockRestore();
      log.mockRestore();
    }
  });

  test('returns an existing completed request idempotently and preserves its usage audit after deletion', async () => {
    const userId = userIds[0]!;
    const requestId = randomUUID();
    const input = 'Synthetic idempotent chat input';
    const conversation = await prisma.chatConversation.create({ data: { userId } });
    const userMessage = await prisma.chatMessage.create({
      data: {
        conversationId: conversation.id, role: ChatMessageRole.USER,
        status: ChatMessageStatus.COMPLETED, content: input, sequence: 1,
      },
    });
    const assistant = await prisma.chatMessage.create({
      data: {
        conversationId: conversation.id, role: ChatMessageRole.ASSISTANT,
        status: ChatMessageStatus.COMPLETED, content: 'Synthetic saved response', sequence: 2,
      },
    });
    await prisma.aIRequestRecord.create({
      data: {
        id: requestId, userId, feature: 'chat', provider: 'openai', status: 'success',
        durationMs: 42, chatConversationId: conversation.id, chatMessageId: assistant.id,
        inputHash: contentHash(input), templateId: 'chat', templateVersion: '1.0.0',
      },
    });
    const response = await request(app).post(base + '/conversations/' + conversation.id + '/messages')
      .set(headers[0]!).send({ clientRequestId: requestId, content: input }).expect(200);
    expect(response.body.data).toMatchObject({
      requestId, idempotent: true, messages: [{ id: userMessage.id }, { id: assistant.id }],
      durationMs: 42,
    });
    await request(app).delete(base + '/conversations/' + conversation.id).set(headers[0]!).send({}).expect(200);
    expect(await prisma.chatMessage.findUnique({ where: { id: assistant.id } })).toBeNull();
    expect(await prisma.aIRequestRecord.findUnique({ where: { id: requestId } }))
      .toMatchObject({ status: 'success', chatConversationId: null, chatMessageId: null });
  });
});
