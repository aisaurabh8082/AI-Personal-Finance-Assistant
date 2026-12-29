import { createHmac } from 'node:crypto';
import { config } from '../../config/env';
import { prisma } from '../../config/prisma';
import { ChatMessageRole, ChatMessageStatus } from '../../generated/prisma/client';
import type { Prisma } from '../../generated/prisma/client';
import { createHttpError } from '../../middleware/error-handler';
import { chatConversationRepository, type ChatConversationPageOptions } from '../../repositories/chat-conversation.repository';
import { chatMessageRepository, type ChatMessagePageOptions } from '../../repositories/chat-message.repository';
import { AIError } from '../ai/errors';
import { generateChatText, generateChatWithTools, textAdmissionPlan } from '../ai/ai.service';
import { MAX_INPUT_CHARS } from '../ai/limits';
import { allowance } from '../ai/controls/budget';
import { chatOutputTokenLimit, chatOutputTokenLimitFor, validateChatAssistantResponse } from './response-validation';
import { CHAT_PROMPT_VERSION, CHAT_SYSTEM_INSTRUCTIONS } from './prompts';
import { buildConversationContext } from './context';
import { executeFinancialTool, financialProviderTools } from './financial-tools';
import { FinancialEvidenceRegistry, deterministicCategoryResponse, deterministicFinancialSummary, validateChatFinancialClaims } from './financial-evidence';
import { enforceChatInput } from './guardrails';

const RECOVERY_BATCH_SIZE = 100;

function requestHash(content: string) {
  return createHmac('sha256', config.jwtSecret)
    .update('ai-chat-idempotency-v1\0')
    .update(content)
    .digest('hex');
}

function ensureAIAvailable() {
  if (!config.openai.enabled) throw new AIError('AI_DISABLED');
  if (!config.openai.settings) throw new AIError('AI_NOT_CONFIGURED');
  if (!chatOutputTokenLimit()) throw new AIError('AI_OUTPUT_LIMIT');
}

async function ensureConsent(userId: string) {
  const preference = await prisma.aIPreference.findUnique({
    where: { userId }, select: { chatConsentAt: true },
  });
  if (!preference?.chatConsentAt) throw new AIError('AI_CHAT_CONSENT_REQUIRED');
}

async function lockUser(tx: Prisma.TransactionClient, userId: string) {
  const users = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
  `;
  if (users.length === 0) throw createHttpError('Authentication required', 401);
}

export async function recoverAbandonedRequests(userId: string) {
  const staleBefore = new Date(Date.now() - (config.openai.settings?.OPENAI_TIMEOUT_MS ?? 30000) - 60000);
  return prisma.$transaction(async tx => {
    const candidates = await tx.aIRequestRecord.findMany({
      where: {
        userId, feature: 'chat', createdAt: { lt: staleBefore },
        chatMessageId: { not: null },
        OR: [
          { status: 'pending' },
          { chatMessage: { is: { role: ChatMessageRole.ASSISTANT, status: ChatMessageStatus.PENDING } } },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: RECOVERY_BATCH_SIZE,
      select: { id: true, status: true, chatConversationId: true, chatMessageId: true },
    });
    let recovered = 0;
    for (const candidate of candidates) {
      if (!candidate.chatConversationId || !candidate.chatMessageId) continue;
      const conversations = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM chat_conversations
        WHERE id = ${candidate.chatConversationId}::uuid AND user_id = ${userId}::uuid
        FOR UPDATE
      `;
      if (conversations.length === 0) continue;

      const current = await tx.aIRequestRecord.findFirst({
        where: {
          id: candidate.id, userId, feature: 'chat',
          chatConversationId: candidate.chatConversationId,
        },
        select: { status: true },
      });
      if (!current) continue;

      if (current.status === 'pending') {
        const pendingAttempt = await tx.aIAttempt.findFirst({
          where: { requestId: candidate.id, status: 'pending' },
          select: { id: true },
        });
        const requestUpdate = await tx.aIRequestRecord.updateMany({
          where: { id: candidate.id, userId, status: 'pending' },
          data: {
            status: pendingAttempt ? 'unknown' : 'abandoned',
            errorCode: 'AI_CHAT_ABANDONED',
            completedAt: new Date(),
          },
        });
        if (requestUpdate.count !== 1) continue;

        if (pendingAttempt) {
          await tx.aIAttempt.updateMany({
            where: { requestId: candidate.id, status: 'pending' },
            data: { status: 'unknown', errorCode: 'AI_CHAT_ABANDONED', completedAt: new Date() },
          });
          await tx.aIReservation.updateMany({
            where: { requestId: candidate.id, state: 'active' }, data: { state: 'unknown' },
          });
        } else {
          await tx.aIReservation.deleteMany({ where: { requestId: candidate.id } });
        }
        await tx.aILease.deleteMany({ where: { owner: candidate.id } });
        await tx.aICircuit.updateMany({ where: { trial: candidate.id }, data: { trial: null } });
      }

      const messageUpdate = await tx.chatMessage.updateMany({
        where: {
          id: candidate.chatMessageId, conversationId: candidate.chatConversationId,
          role: ChatMessageRole.ASSISTANT, status: ChatMessageStatus.PENDING,
        },
        data: { status: ChatMessageStatus.FAILED, updatedAt: new Date() },
      });
      if (messageUpdate.count === 1) {
        await tx.chatConversation.update({
          where: { id: candidate.chatConversationId }, data: { updatedAt: new Date() },
        });
        recovered++;
      }
    }
    return recovered;
  }, { isolationLevel: 'ReadCommitted' });
}

export async function chatStatus(userId: string) {
  await recoverAbandonedRequests(userId);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw createHttpError('Authentication required', 401);
  const preference = await prisma.aIPreference.findUnique({
    where: { userId }, select: { chatConsentAt: true },
  });
  const consented = preference?.chatConsentAt !== null && preference?.chatConsentAt !== undefined;
  const reason = !config.openai.enabled ? 'AI_DISABLED'
    : !config.openai.settings ? 'AI_NOT_CONFIGURED'
    : !chatOutputTokenLimit() ? 'AI_OUTPUT_LIMIT'
    : !consented ? 'AI_CHAT_CONSENT_REQUIRED' : null;
  const { remainingGenerations } = await allowance(userId);
  return {
    enabled: config.openai.enabled,
    configured: Boolean(config.openai.settings),
    available: reason === null,
    reason,
    consented,
    consentAt: preference?.chatConsentAt ?? null,
    historyAvailable: true,
    connectivityVerified: false,
    messageLimit: Math.min(config.chatMessageMaxLength, MAX_INPUT_CHARS),
    outputTokenLimit: chatOutputTokenLimit(),
    remainingGenerations,
  };
}

export async function setChatConsent(userId: string, accepted: boolean) {
  return prisma.$transaction(async tx => {
    await lockUser(tx, userId);
    const chatConsentAt = accepted ? new Date() : null;
    const preference = await tx.aIPreference.upsert({
      where: { userId },
      create: { userId, chatConsentAt },
      update: { chatConsentAt },
      select: { chatConsentAt: true },
    });
    return { consented: preference.chatConsentAt !== null, consentAt: preference.chatConsentAt };
  });
}

export async function createConversation(userId: string, title?: string) {
  return chatConversationRepository.create(userId, title);
}

export async function listConversations(
  userId: string,
  options: ChatConversationPageOptions,
  search?: string,
) {
  await recoverAbandonedRequests(userId);
  return search === undefined
    ? chatConversationRepository.list(userId, options)
    : chatConversationRepository.searchTitles(userId, search, options);
}

export async function searchChatMessages(userId: string, search: string, options: ChatConversationPageOptions) {
  await recoverAbandonedRequests(userId);
  return chatConversationRepository.searchMessages(userId, search, options);
}

export async function getConversation(userId: string, conversationId: string) {
  await recoverAbandonedRequests(userId);
  return chatConversationRepository.getById(userId, conversationId);
}

export async function renameConversation(userId: string, conversationId: string, title: string) {
  return chatConversationRepository.rename(userId, conversationId, title);
}

export async function deleteConversation(userId: string, conversationId: string) {
  return chatConversationRepository.delete(userId, conversationId);
}

export async function getMessages(
  userId: string,
  conversationId: string,
  options: ChatMessagePageOptions,
) {
  await recoverAbandonedRequests(userId);
  return chatMessageRepository.getMessages(userId, conversationId, options);
}

function failedRequest() {
  return new AIError('AI_CHAT_REQUEST_FAILED');
}

async function existingSubmission(
  userId: string,
  conversationId: string,
  requestId: string,
  contentHash: string,
) {
  const request = await prisma.aIRequestRecord.findFirst({
    where: { id: requestId, userId, feature: 'chat', chatConversationId: conversationId },
    select: {
      id: true, status: true, inputHash: true, durationMs: true,
      chatMessage: {
        select: {
          id: true, role: true, content: true, status: true, sequence: true, createdAt: true, updatedAt: true,
        },
      },
      attempts: {
        orderBy: { number: 'desc' }, take: 1,
        select: {
          inputTokens: true, cachedInputTokens: true, outputTokens: true,
          totalTokens: true, costUsd: true,
        },
      },
    },
  });
  if (!request) return null;
  if (request.inputHash !== contentHash) throw new AIError('AI_CHAT_REQUEST_CONFLICT');
  if (request.status === 'pending') throw new AIError('AI_CHAT_GENERATION_IN_PROGRESS');
  if (request.status !== 'success' || request.chatMessage?.status !== ChatMessageStatus.COMPLETED) {
    throw failedRequest();
  }
  const assistantMessage = request.chatMessage;
  const userMessage = await prisma.chatMessage.findFirst({
    where: {
      conversationId, sequence: assistantMessage.sequence - 1,
      role: ChatMessageRole.USER, conversation: { userId },
    },
  });
  if (!userMessage) throw failedRequest();
  const attempt = request.attempts[0];
  return {
    requestId: request.id,
    idempotent: true,
    messages: [userMessage, assistantMessage],
    usage: {
      inputTokens: attempt?.inputTokens ?? null,
      cachedInputTokens: attempt?.cachedInputTokens ?? null,
      outputTokens: attempt?.outputTokens ?? null,
      totalTokens: attempt?.totalTokens ?? null,
    },
    estimatedCostUsd: attempt?.costUsd?.toString() ?? null,
    durationMs: request.durationMs,
  };
}

function logFailure(requestId: string, stage: string, error: unknown, started: number) {
  const code = error instanceof AIError ? error.code : 'AI_INTERNAL_ERROR';
  console.info(JSON.stringify({
    event: 'chat_failure', requestId, stage, errorCode: code,
    durationMs: Math.max(0, Math.round(performance.now() - started)),
  }));
}

export async function sendMessage(
  userId: string,
  conversationId: string,
  requestId: string,
  content: string,
  signal?: AbortSignal,
) {
  const started = performance.now();
  const contentHash = requestHash(content);
  await recoverAbandonedRequests(userId);
  await chatMessageRepository.assertOwnedConversation(userId, conversationId);
  const existing = await existingSubmission(userId, conversationId, requestId, contentHash);
  if (existing) return existing;
  ensureAIAvailable();
  await ensureConsent(userId);
  enforceChatInput(content);
  if (content.length > Math.min(config.chatMessageMaxLength, MAX_INPUT_CHARS)) {
    throw new AIError('AI_INVALID_REQUEST');
  }
  const model = config.openai.settings?.OPENAI_MODEL;
  const maxOutputTokens = chatOutputTokenLimitFor(content);
  const conversationContext = await buildConversationContext({
    userId, conversationId, currentMessageContent: content,
    requestId, instructions: CHAT_SYSTEM_INSTRUCTIONS,
  });
  const aiRequest = {
    userId, feature: 'chat', requestId, input: conversationContext.messages,
    instructions: CHAT_SYSTEM_INSTRUCTIONS, maxOutputTokens, reservationScope: conversationId,
  };
  const plan = model ? textAdmissionPlan(aiRequest, model) : null;
  if (!model || !plan) throw new AIError('AI_NOT_CONFIGURED');

  let exchange: Awaited<ReturnType<typeof chatMessageRepository.prepareExchange>>;
  try {
    exchange = await chatMessageRepository.prepareExchange(
      userId, conversationId, requestId, contentHash, model, plan, content, CHAT_PROMPT_VERSION,
    );
  } catch (error) {
    if (error instanceof AIError && error.code === 'AI_CHAT_REQUEST_CONFLICT') {
      const raced = await existingSubmission(userId, conversationId, requestId, contentHash);
      if (raced) return raced;
    }
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      const raced = await existingSubmission(userId, conversationId, requestId, contentHash);
      if (raced) return raced;
      throw new AIError('AI_CHAT_REQUEST_CONFLICT');
    }
    throw error;
  }

  try {
    const evidence = new FinancialEvidenceRegistry(requestId, userId, conversationId);
    let response = config.chatTools.enabled === 'true'
      ? await generateChatWithTools(aiRequest, signal, validateChatAssistantResponse, true, CHAT_PROMPT_VERSION,
        financialProviderTools(), call => {
          let args: unknown;
          try { args = JSON.parse(call.arguments); } catch { throw new AIError('AI_INVALID_REQUEST'); }
          return executeFinancialTool({ userId, conversationId, ...(signal && { signal }) }, call.name, args).then(result => {
            if (result && typeof result === 'object') evidence.add(call.name, result as Record<string, unknown>);
            return result;
          });
        })
      : await generateChatText(aiRequest, signal, validateChatAssistantResponse, true, CHAT_PROMPT_VERSION);
    if (config.chatTools.enabled === 'true') {
      try { validateChatFinancialClaims(response.text, evidence); }
      catch (error) {
        const fallback = deterministicCategoryResponse(content, evidence) ?? deterministicFinancialSummary(content, evidence);
        if (!fallback) throw error;
        response = { ...response, text: fallback };
      }
    }
    const assistantMessage = await chatMessageRepository.completeAssistantMessage(
      userId, conversationId, exchange.assistantMessage.id, response.text,
    );
    const { inputTokens, cachedInputTokens, outputTokens, totalTokens } = response.usage ?? {};
    return {
      requestId, idempotent: false,
      messages: [exchange.userMessage, assistantMessage],
      usage: {
        inputTokens: inputTokens ?? null,
        cachedInputTokens: cachedInputTokens ?? null,
        outputTokens: outputTokens ?? null,
        totalTokens: totalTokens ?? null,
      },
      estimatedCostUsd: response.estimatedCostUsd ?? null,
      durationMs: Math.max(0, Math.round(performance.now() - started)),
    };
  } catch (error) {
    const stage = signal?.aborted ? 'cancelled' : 'generation';
    logFailure(requestId, stage, error, started);
    try {
      if (error instanceof AIError && error.code === 'AI_CANCELLED') {
        await chatMessageRepository.markAssistantCancelled(userId, conversationId, exchange.assistantMessage.id);
      } else {
        await chatMessageRepository.markAssistantFailed(userId, conversationId, exchange.assistantMessage.id);
      }
    } catch (statusError) {
      logFailure(requestId, 'message_status', statusError, started);
    }
    throw error;
  }
}
