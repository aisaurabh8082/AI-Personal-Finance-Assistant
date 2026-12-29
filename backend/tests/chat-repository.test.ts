import './guard.cjs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import {
  ChatMessageRole, ChatMessageStatus, TransactionType,
} from '../src/generated/prisma/client';
import { prisma } from '../src/config/prisma';
import { chatConversationRepository } from '../src/repositories/chat-conversation.repository';
import { chatMessageRepository } from '../src/repositories/chat-message.repository';
import { config } from '../src/config/env';

const userId = randomUUID();
const otherUserId = randomUUID();
const accounts = [userId, otherUserId];

async function expectValidationError(operation: () => unknown) {
  await expect(Promise.resolve().then(operation)).rejects.toMatchObject({ statusCode: 400 });
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: accounts.map(id => ({
      id, fullName: 'Synthetic Chat Test', email: `${id}@example.test`,
      mobile: '9876543210', passwordHash: 'synthetic-only', termsAcceptedAt: new Date(),
    })),
  });
});

beforeEach(async () => {
  await prisma.chatConversation.deleteMany({ where: { userId: { in: accounts } } });
});

afterAll(async () => {
  try {
    await prisma.chatConversation.deleteMany({ where: { userId: { in: accounts } } });
    await prisma.user.deleteMany({ where: { id: { in: accounts } } });
  } finally {
    await prisma.$disconnect();
  }
});

describe('chat conversation repository', () => {
  test('creates a UUID conversation with the default title and owner scope', async () => {
    const conversation = await chatConversationRepository.create(userId);
    expect(conversation).toMatchObject({
      id: expect.any(String), userId, title: 'New conversation', lastMessageAt: null,
    });
    expect(await chatConversationRepository.getById(userId, conversation.id)).toEqual(conversation);
    await expect(chatConversationRepository.getById(otherUserId, conversation.id))
      .rejects.toMatchObject({ statusCode: 404 });
  });

  test('normalizes titles and lists, paginates, searches and renames only owned conversations', async () => {
    const conversations = await Promise.all([
      chatConversationRepository.create(userId, '  Monthly   budget review '),
      chatConversationRepository.create(userId, 'Travel savings'),
      chatConversationRepository.create(userId, 'Monthly bills'),
    ]);
    const fixedTime = new Date('2026-01-02T03:04:05.000Z');
    await prisma.chatConversation.updateMany({
      where: { id: { in: conversations.map(item => item.id) } },
      data: { updatedAt: fixedTime },
    });

    const first = await chatConversationRepository.list(userId, { page: 1, pageSize: 2 });
    const second = await chatConversationRepository.list(userId, { page: 2, pageSize: 2 });
    expect(first.total).toBe(3);
    expect(first.items).toHaveLength(2);
    expect(second.items).toHaveLength(1);
    expect([...first.items, ...second.items].map(item => item.id))
      .toEqual([...conversations].map(item => item.id).sort().reverse());

    const found = await chatConversationRepository.searchTitles(userId, ' monthly ', { pageSize: 10 });
    expect(found.total).toBe(2);
    expect(found.items.every(item => item.title.toLowerCase().includes('monthly'))).toBe(true);
    expect((await chatConversationRepository.searchTitles(otherUserId, 'monthly')).total).toBe(0);

    const renamed = await chatConversationRepository.rename(userId, conversations[1]!.id, '  Trip   planning ');
    expect(renamed.title).toBe('Trip planning');
    await expect(chatConversationRepository.rename(otherUserId, conversations[1]!.id, 'Nope'))
      .rejects.toMatchObject({ statusCode: 404 });
    await expect(chatConversationRepository.list(userId, { pageSize: 51 }))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  test('deletes only an owned conversation and cascades its messages', async () => {
    const conversation = await chatConversationRepository.create(userId);
    const message = await chatMessageRepository.createUserMessage(userId, conversation.id, 'Synthetic note');
    await expect(chatConversationRepository.delete(otherUserId, conversation.id))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(await prisma.chatMessage.findUnique({ where: { id: message.id } })).not.toBeNull();
    await chatConversationRepository.delete(userId, conversation.id);
    expect(await prisma.chatConversation.findUnique({ where: { id: conversation.id } })).toBeNull();
    expect(await prisma.chatMessage.findUnique({ where: { id: message.id } })).toBeNull();
  });

  test('updates recent activity timestamps for explicit activity', async () => {
    const conversation = await chatConversationRepository.create(userId);
    const activityAt = await chatConversationRepository.updateActivity(userId, conversation.id);
    const updated = await chatConversationRepository.getById(userId, conversation.id);
    expect(updated.updatedAt.getTime()).toBe(activityAt.getTime());
    expect(updated.lastMessageAt?.getTime()).toBe(activityAt.getTime());
  });
});

describe('chat message repository', () => {
  test('creates messages with allowed roles and enforces assistant status transitions', async () => {
    const conversation = await chatConversationRepository.create(userId);
    const userMessage = await chatMessageRepository.createUserMessage(userId, conversation.id, 'Question');
    const completed = await chatMessageRepository.createPendingAssistantMessage(userId, conversation.id);
    const failed = await chatMessageRepository.createPendingAssistantMessage(userId, conversation.id);
    const cancelled = await chatMessageRepository.createPendingAssistantMessage(userId, conversation.id);

    expect(userMessage).toMatchObject({
      role: ChatMessageRole.USER, status: ChatMessageStatus.COMPLETED, sequence: 1,
    });
    expect(completed).toMatchObject({
      role: ChatMessageRole.ASSISTANT, status: ChatMessageStatus.PENDING, content: '', sequence: 2,
    });
    expect((await chatMessageRepository.completeAssistantMessage(
      userId, conversation.id, completed.id, 'Answer',
    )).status).toBe(ChatMessageStatus.COMPLETED);
    expect((await chatMessageRepository.markAssistantFailed(userId, conversation.id, failed.id)).status)
      .toBe(ChatMessageStatus.FAILED);
    expect((await chatMessageRepository.markAssistantCancelled(userId, conversation.id, cancelled.id)).status)
      .toBe(ChatMessageStatus.CANCELLED);
    await expect(chatMessageRepository.markAssistantFailed(userId, conversation.id, completed.id))
      .rejects.toMatchObject({ statusCode: 409 });
    await expect(chatMessageRepository.completeAssistantMessage(
      userId, conversation.id, userMessage.id, 'Not an assistant response',
    )).rejects.toMatchObject({ statusCode: 404 });
    await expect(chatMessageRepository.completeAssistantMessage(
      otherUserId, conversation.id, completed.id, 'Private',
    )).rejects.toMatchObject({ statusCode: 404 });
    await expect(chatMessageRepository.createUserMessage(
      otherUserId, conversation.id, 'Private',
    )).rejects.toMatchObject({ statusCode: 404 });
    expect((await chatConversationRepository.getById(userId, conversation.id)).lastMessageAt).not.toBeNull();
  });

  test('allocates conversation-local sequence numbers safely under concurrent writes', async () => {
    const conversation = await chatConversationRepository.create(userId);
    const inserted = await Promise.all(Array.from({ length: 12 }, (_, index) =>
      chatMessageRepository.createUserMessage(userId, conversation.id, `Message ${index}`)));
    const ordered = await prisma.chatMessage.findMany({
      where: { conversationId: conversation.id }, orderBy: { sequence: 'asc' },
    });
    expect(ordered.map(message => message.sequence)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(new Set(inserted.map(message => message.sequence)).size).toBe(12);

    await expect(prisma.chatMessage.create({
      data: {
        conversationId: conversation.id, role: ChatMessageRole.USER,
        status: ChatMessageStatus.COMPLETED, content: 'Duplicate', sequence: 1,
      },
    })).rejects.toMatchObject({ code: 'P2002' });
  });

  test('provides stable ordered message pages and a chronological latest-message window', async () => {
    const conversation = await chatConversationRepository.create(userId);
    await Promise.all(Array.from({ length: 5 }, (_, index) =>
      chatMessageRepository.createUserMessage(userId, conversation.id, `Message ${index + 1}`)));
    const first = await chatMessageRepository.getMessages(userId, conversation.id, { page: 1, pageSize: 2 });
    const second = await chatMessageRepository.paginateMessages(userId, conversation.id, 2, 2);
    expect(first.items.map(item => item.sequence)).toEqual([1, 2]);
    expect(second.items.map(item => item.sequence)).toEqual([3, 4]);
    expect(first.total).toBe(5);
    expect((await chatMessageRepository.latestMessages(userId, conversation.id, 3))
      .map(item => item.sequence)).toEqual([3, 4, 5]);
    await expect(chatMessageRepository.getMessages(otherUserId, conversation.id))
      .rejects.toMatchObject({ statusCode: 404 });
  });

  test('rejects invalid, oversized and clearly identifiable sensitive content', async () => {
    const conversation = await chatConversationRepository.create(userId);
    const oversized = 'x'.repeat(config.chatMessageMaxLength + 1);
    for (const content of ['', '   ', oversized, 'API_KEY=sk-secret_value_12345',
      'SSN 123-45-6789', 'PAN ABCDE1234F', 'Card 4111 1111 1111 1111', 'with\u0000null']) {
      await expectValidationError(() =>
        chatMessageRepository.createUserMessage(userId, conversation.id, content));
    }
    await expectValidationError(() =>
      chatMessageRepository.completeAssistantMessage(userId, conversation.id, randomUUID(), ''));
    await expectValidationError(() =>
      chatConversationRepository.create(userId, 'x'.repeat(121)));
    await expectValidationError(() =>
      chatConversationRepository.create(userId, '  \t '));
  });

  test('rolls back message creation when updating conversation activity fails', async () => {
    const conversation = await chatConversationRepository.create(userId);
    const sentinel = new Date('2001-01-01T00:00:00.000Z');
    await prisma.chatConversation.update({
      where: { id: conversation.id }, data: { lastMessageAt: sentinel, updatedAt: sentinel },
    });
    await prisma.$executeRaw`
      CREATE FUNCTION chat_repository_test_reject_activity() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.last_message_at = TIMESTAMP '2001-01-01 00:00:00.000' THEN
          RAISE EXCEPTION 'synthetic activity update failure';
        END IF;
        RETURN NEW;
      END $$`;
    await prisma.$executeRaw`
      CREATE TRIGGER chat_repository_test_reject_activity
      BEFORE UPDATE ON chat_conversations
      FOR EACH ROW EXECUTE FUNCTION chat_repository_test_reject_activity()`;
    try {
      await expect(chatMessageRepository.createUserMessage(userId, conversation.id, 'Rollback'))
        .rejects.toThrow();
      expect(await prisma.chatMessage.count({ where: { conversationId: conversation.id } })).toBe(0);
      const unchanged = await prisma.chatConversation.findUniqueOrThrow({ where: { id: conversation.id } });
      expect(unchanged.lastMessageAt?.getTime()).toBe(sentinel.getTime());
      expect(unchanged.updatedAt.getTime()).toBe(sentinel.getTime());
    } finally {
      await prisma.$executeRaw`DROP TRIGGER chat_repository_test_reject_activity ON chat_conversations`;
      await prisma.$executeRaw`DROP FUNCTION chat_repository_test_reject_activity()`;
    }
  });
});

test('existing account deletion restrictions preserve financial and AI audit records while chat cascades', async () => {
  const deletionUserId = randomUUID();
  const email = `${deletionUserId}@example.test`;
  try {
    await prisma.user.create({
      data: {
        id: deletionUserId, fullName: 'Deletion Fixture', email, mobile: '9876543210',
        passwordHash: 'synthetic-only', termsAcceptedAt: new Date(),
      },
    });
    const category = await prisma.category.create({
      data: { userId: deletionUserId, name: 'Synthetic category', type: TransactionType.EXPENSE },
    });
    const transaction = await prisma.transaction.create({
      data: {
        userId: deletionUserId, categoryId: category.id, type: TransactionType.EXPENSE,
        amount: '12.34', description: 'Synthetic transaction',
        transactionDate: new Date('2026-01-01T00:00:00.000Z'),
      },
    });
    const usage = await prisma.aIRequestRecord.create({
      data: { id: randomUUID(), userId: deletionUserId, provider: 'synthetic', feature: 'test' },
    });
    const conversation = await chatConversationRepository.create(deletionUserId);
    const message = await chatMessageRepository.createUserMessage(deletionUserId, conversation.id, 'Synthetic');

    await expect(prisma.user.delete({ where: { id: deletionUserId } })).rejects.toMatchObject({ code: 'P2003' });
    expect(await prisma.transaction.findUnique({ where: { id: transaction.id } })).not.toBeNull();
    expect(await prisma.aIRequestRecord.findUnique({ where: { id: usage.id } })).not.toBeNull();
    expect(await prisma.chatMessage.findUnique({ where: { id: message.id } })).not.toBeNull();

    await prisma.aIRequestRecord.delete({ where: { id: usage.id } });
    await prisma.transaction.delete({ where: { id: transaction.id } });
    await prisma.category.delete({ where: { id: category.id } });
    await prisma.user.delete({ where: { id: deletionUserId } });
    expect(await prisma.chatConversation.findUnique({ where: { id: conversation.id } })).toBeNull();
    expect(await prisma.chatMessage.findUnique({ where: { id: message.id } })).toBeNull();
  } finally {
    await prisma.aIRequestRecord.deleteMany({ where: { userId: deletionUserId } });
    await prisma.transaction.deleteMany({ where: { userId: deletionUserId } });
    await prisma.category.deleteMany({ where: { userId: deletionUserId } });
    await prisma.user.deleteMany({ where: { id: deletionUserId } });
  }
});
