import { prisma } from '../config/prisma';
import { ChatMessageRole, ChatMessageStatus } from '../generated/prisma/client';
import type { Prisma } from '../generated/prisma/client';
import { createHttpError } from '../middleware/error-handler';
import { admitChatWithinTransaction } from '../services/ai/controls/settings';
import { reserve, type Plan } from '../services/ai/controls/budget';
import { AIError } from '../services/ai/errors';
import { validateChatContent } from '../validations/chat.validation';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const MAX_OFFSET = 100000;

type PageOptions = { page?: number; pageSize?: number };

function getPage(options: PageOptions = {}) {
  const page = options.page ?? 1;
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const skip = (page - 1) * pageSize;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize)
      || pageSize < 1 || pageSize > MAX_PAGE_SIZE || skip > MAX_OFFSET) {
    throw createHttpError('Invalid pagination options', 400);
  }
  return { page, pageSize, skip };
}

function conversationNotFound() {
  return createHttpError('Conversation not found', 404);
}

async function lockOwnedConversation(
  tx: Prisma.TransactionClient,
  userId: string,
  conversationId: string,
) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM chat_conversations
    WHERE id = ${conversationId}::uuid AND user_id = ${userId}::uuid
    FOR UPDATE
  `;
  if (rows.length === 0) throw conversationNotFound();
}

async function createMessage(
  userId: string,
  conversationId: string,
  role: ChatMessageRole,
  status: ChatMessageStatus,
  content: string,
) {
  return prisma.$transaction(async tx => {
    await lockOwnedConversation(tx, userId, conversationId);
    const { _max } = await tx.chatMessage.aggregate({
      where: { conversationId },
      _max: { sequence: true },
    });
    const createdAt = new Date();
    const message = await tx.chatMessage.create({
      data: {
        conversationId,
        role,
        status,
        content,
        sequence: (_max.sequence ?? 0) + 1,
        createdAt,
        updatedAt: createdAt,
      },
    });
    await tx.chatConversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: createdAt, updatedAt: createdAt },
    });
    return message;
  }, { isolationLevel: 'ReadCommitted' });
}

async function prepareExchange(
  userId: string,
  conversationId: string,
  requestId: string,
  inputHash: string,
  model: string | undefined,
  admissionPlan: Plan,
  content: string,
  promptVersion: string,
) {
  return prisma.$transaction(async tx => {
    const userRows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
    `;
    if (userRows.length === 0) throw createHttpError('Authentication required', 401);
    const preference = await tx.aIPreference.findUnique({
      where: { userId }, select: { chatConsentAt: true },
    });
    if (!preference?.chatConsentAt) throw new AIError('AI_CHAT_CONSENT_REQUIRED');
    if (await tx.aIRequestRecord.findUnique({ where: { id: requestId }, select: { id: true } })) {
      throw new AIError('AI_CHAT_REQUEST_CONFLICT');
    }

    await admitChatWithinTransaction(tx, userId);
    await lockOwnedConversation(tx, userId, conversationId);
    if (await tx.aIRequestRecord.findFirst({
      where: { userId, chatConversationId: conversationId, feature: 'chat', status: 'pending' },
      select: { id: true },
    })) {
      throw new AIError('AI_CHAT_GENERATION_IN_PROGRESS');
    }

    await tx.aIRequestRecord.create({
      data: {
        id: requestId, userId, feature: 'chat', provider: 'openai', model: model ?? null,
        templateId: 'chat', templateVersion: promptVersion,
        chatConversationId: conversationId, inputHash,
      },
    });
    await reserve(tx, requestId, admissionPlan);

    const { _max } = await tx.chatMessage.aggregate({
      where: { conversationId }, _max: { sequence: true },
    });
    const firstSequence = (_max.sequence ?? 0) + 1;
    const createdAt = new Date();
    const userMessage = await tx.chatMessage.create({
      data: {
        conversationId, role: ChatMessageRole.USER, status: ChatMessageStatus.COMPLETED,
        content, sequence: firstSequence, createdAt, updatedAt: createdAt,
      },
    });
    const assistantMessage = await tx.chatMessage.create({
      data: {
        conversationId, role: ChatMessageRole.ASSISTANT, status: ChatMessageStatus.PENDING,
        content: '', sequence: firstSequence + 1, createdAt, updatedAt: createdAt,
      },
    });
    await tx.chatConversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: createdAt, updatedAt: createdAt },
    });
    await tx.aIRequestRecord.update({
      where: { id: requestId }, data: { chatMessageId: assistantMessage.id },
    });
    return { userMessage, assistantMessage, requestId };
  }, { isolationLevel: 'ReadCommitted' });
}

async function transitionAssistant(
  userId: string,
  conversationId: string,
  messageId: string,
  status: ChatMessageStatus,
  content?: string,
) {
  return prisma.$transaction(async tx => {
    await lockOwnedConversation(tx, userId, conversationId);
    const existing = await tx.chatMessage.findFirst({
      where: { id: messageId, conversationId, role: ChatMessageRole.ASSISTANT },
      select: { id: true, status: true },
    });
    if (!existing) throw createHttpError('Message not found', 404);
    if (existing.status !== ChatMessageStatus.PENDING) {
      throw createHttpError('Invalid message status transition', 409);
    }
    const updatedAt = new Date();
    const update = await tx.chatMessage.updateMany({
      where: {
        id: messageId,
        conversationId,
        role: ChatMessageRole.ASSISTANT,
        status: ChatMessageStatus.PENDING,
        conversation: { userId },
      },
      data: { status, ...(content === undefined ? {} : { content }), updatedAt },
    });
    if (update.count !== 1) throw createHttpError('Invalid message status transition', 409);
    await tx.chatConversation.update({
      where: { id: conversationId },
      data: { updatedAt },
    });
    return tx.chatMessage.findFirstOrThrow({
      where: { id: messageId, conversationId },
    });
  }, { isolationLevel: 'ReadCommitted' });
}

async function verifyOwnedConversation(userId: string, conversationId: string) {
  const conversation = await prisma.chatConversation.findFirst({
    where: { id: conversationId, userId },
    select: { id: true },
  });
  if (!conversation) throw conversationNotFound();
}

async function pageMessages(
  userId: string,
  conversationId: string,
  options: PageOptions,
) {
  const { page, pageSize, skip } = getPage(options);
  await verifyOwnedConversation(userId, conversationId);
  const where = { conversationId };
  const [items, total] = await prisma.$transaction([
    prisma.chatMessage.findMany({
      where, orderBy: { sequence: 'asc' }, skip, take: pageSize,
    }),
    prisma.chatMessage.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export const chatMessageRepository = {
  prepareExchange(userId: string, conversationId: string, requestId: string, inputHash: string,
    model: string | undefined, admissionPlan: Plan, content: string, promptVersion: string) {
    return prepareExchange(
      userId, conversationId, requestId, inputHash, model, admissionPlan, validateChatContent(content), promptVersion,
    );
  },

  createUserMessage(userId: string, conversationId: string, content: string) {
    return createMessage(
      userId, conversationId, ChatMessageRole.USER, ChatMessageStatus.COMPLETED,
      validateChatContent(content),
    );
  },

  createPendingAssistantMessage(userId: string, conversationId: string, content = '') {
    return createMessage(
      userId, conversationId, ChatMessageRole.ASSISTANT, ChatMessageStatus.PENDING,
      validateChatContent(content, true),
    );
  },

  completeAssistantMessage(userId: string, conversationId: string, messageId: string, content: string) {
    return transitionAssistant(
      userId, conversationId, messageId, ChatMessageStatus.COMPLETED,
      validateChatContent(content),
    );
  },

  markAssistantFailed(userId: string, conversationId: string, messageId: string) {
    return transitionAssistant(userId, conversationId, messageId, ChatMessageStatus.FAILED);
  },

  markAssistantCancelled(userId: string, conversationId: string, messageId: string) {
    return transitionAssistant(userId, conversationId, messageId, ChatMessageStatus.CANCELLED);
  },

  getMessages(userId: string, conversationId: string, options: PageOptions = {}) {
    return pageMessages(userId, conversationId, options);
  },

  paginateMessages(userId: string, conversationId: string, page: number, pageSize = DEFAULT_PAGE_SIZE) {
    return pageMessages(userId, conversationId, { page, pageSize });
  },

  async latestMessages(userId: string, conversationId: string, limit = 20) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
      throw createHttpError('Invalid message limit', 400);
    }
    await verifyOwnedConversation(userId, conversationId);
    const items = await prisma.chatMessage.findMany({
      where: { conversationId },
      orderBy: { sequence: 'desc' },
      take: limit,
    });
    return items.reverse();
  },

  assertOwnedConversation(userId: string, conversationId: string) {
    return verifyOwnedConversation(userId, conversationId);
  },
};

export type ChatMessagePageOptions = PageOptions;
