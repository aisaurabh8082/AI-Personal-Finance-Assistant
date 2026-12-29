import { prisma } from '../config/prisma';
import { createHttpError } from '../middleware/error-handler';
import { normalizeConversationTitle } from '../validations/chat.validation';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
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

function notFound() {
  return createHttpError('Conversation not found', 404);
}

async function getConversationById(userId: string, conversationId: string) {
  const conversation = await prisma.chatConversation.findFirst({
    where: { id: conversationId, userId },
  });
  if (!conversation) throw notFound();
  return conversation;
}

async function pageConversations(userId: string, options: PageOptions, title?: string) {
  const { page, pageSize, skip } = getPage(options);
  const where = {
    userId,
    ...(title === undefined ? {} : { title: { contains: title, mode: 'insensitive' as const } }),
  };
  const [items, total] = await prisma.$transaction([
    prisma.chatConversation.findMany({
      where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip, take: pageSize,
    }),
    prisma.chatConversation.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export const chatConversationRepository = {
  create(userId: string, title?: string) {
    return prisma.chatConversation.create({
      data: { userId, title: normalizeConversationTitle(title) },
    });
  },

  getById: getConversationById,

  list(userId: string, options: PageOptions = {}) {
    return pageConversations(userId, options);
  },

  searchTitles(userId: string, search: string, options: PageOptions = {}) {
    const title = search.trim().replace(/\s+/g, ' ');
    if (!title || title.length > 120 || title.includes('\0')) {
      throw createHttpError('Invalid conversation search', 400);
    }
    return pageConversations(userId, options, title);
  },

  async searchMessages(userId: string, search: string, options: PageOptions = {}) {
    const term = search.trim().replace(/\s+/g, ' ');
    if (!term || term.length > 120 || term.includes('\0')) throw createHttpError('Invalid conversation search', 400);
    const { page, pageSize, skip } = getPage(options);
    const where = { conversation: { userId }, status: 'COMPLETED' as const, content: { contains: term, mode: 'insensitive' as const } };
    const [items, total] = await prisma.$transaction([
      prisma.chatMessage.findMany({ where, orderBy: [{ createdAt:'desc' }, { id:'desc' }], skip, take:pageSize,
        select: { id:true, role:true, content:true, createdAt:true, conversation: { select: { id:true, title:true, updatedAt:true } } } }),
      prisma.chatMessage.count({ where }),
    ]);
    return { items: items.map(item => ({ conversationId:item.conversation.id, conversationTitle:item.conversation.title,
      messageId:item.id, role:item.role, snippet:item.content.slice(0,240), createdAt:item.createdAt,
      lastActivityAt:item.conversation.updatedAt })), total, page, pageSize };
  },

  async rename(userId: string, conversationId: string, title: string) {
    const normalized = normalizeConversationTitle(title);
    const result = await prisma.chatConversation.updateMany({
      where: { id: conversationId, userId },
      data: { title: normalized },
    });
    if (result.count !== 1) throw notFound();
    return getConversationById(userId, conversationId);
  },

  async updateActivity(userId: string, conversationId: string) {
    const activityAt = new Date();
    const result = await prisma.chatConversation.updateMany({
      where: { id: conversationId, userId },
      data: { updatedAt: activityAt, lastMessageAt: activityAt },
    });
    if (result.count !== 1) throw notFound();
    return activityAt;
  },

  async delete(userId: string, conversationId: string) {
    const result = await prisma.chatConversation.deleteMany({
      where: { id: conversationId, userId },
    });
    if (result.count !== 1) throw notFound();
  },
};

export type ChatConversationPageOptions = PageOptions;
