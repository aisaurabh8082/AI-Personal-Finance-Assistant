import { config } from '../../config/env';
import { AIError } from '../ai/errors';
import type { ProviderMessage } from '../ai/types';
import { chatMessageRepository } from '../../repositories/chat-message.repository';
import { ChatMessageRole, ChatMessageStatus } from '../../generated/prisma/client';
import { containsSensitiveData } from '../../validations/chat.validation';
import { estimateConversationTokens } from './token-estimation';

export interface ConversationContext {
  messages: ProviderMessage[];
  metadata: { schemaVersion: '1.0'; strategy: 'recent_complete_turns'; includedHistoryMessages: number; omittedHistoryMessages: number; estimatedInputTokens: number; inputTokenLimit: number; reduced: boolean; historyExcludedForPrivacy: boolean };
}

export async function buildConversationContext(input: {
  userId: string; conversationId: string; currentMessageId?: string; currentMessageContent?: string; requestId?: string; instructions: string;
}): Promise<ConversationContext> {
  const messages = await chatMessageRepository.latestMessages(input.userId, input.conversationId, config.chatContext.maxMessages + 2);
  const current = input.currentMessageId
    ? messages.find(message => message.id === input.currentMessageId)
    : input.currentMessageContent ? { content: input.currentMessageContent, sequence: Number.MAX_SAFE_INTEGER, role: ChatMessageRole.USER, status: ChatMessageStatus.COMPLETED } : undefined;
  if (!current || current.role !== ChatMessageRole.USER || current.status !== ChatMessageStatus.COMPLETED || !current.content.trim()) {
    throw new AIError('AI_INVALID_REQUEST');
  }
  const eligible = messages.filter(message => message.sequence < current.sequence
    && (message.status === ChatMessageStatus.COMPLETED)
    && (message.role === ChatMessageRole.USER || message.role === ChatMessageRole.ASSISTANT)
    && message.content.trim().length > 0);
  const safe: ProviderMessage[] = [];
  let excludedForPrivacy = false;
  for (const message of eligible) {
    if (containsSensitiveData(message.content)) { excludedForPrivacy = true; continue; }
    safe.push({ role: message.role === ChatMessageRole.USER ? 'user' : 'assistant', content: message.content });
  }
  const currentMessage: ProviderMessage = { role: 'user', content: current.content };
  if (containsSensitiveData(current.content)) throw new AIError('AI_INPUT_GUARDRAIL_REJECTED');
  const budget = Math.max(1, config.chatContext.maxInputTokens - config.chatContext.tokenSafetyMargin);
  let selected = safe.slice(-Math.min(config.chatContext.maxMessages, config.chatContext.recentMessagesLimit));
  while (selected.length && estimateConversationTokens([...selected, currentMessage], input.instructions) > budget) selected = selected.slice(2);
  if (estimateConversationTokens([...selected, currentMessage], input.instructions) > budget) throw new AIError('AI_CONTEXT_TOO_LARGE');
  return {
    messages: [...selected, currentMessage],
    metadata: {
      schemaVersion: '1.0', strategy: 'recent_complete_turns', includedHistoryMessages: selected.length,
      omittedHistoryMessages: eligible.length - selected.length, estimatedInputTokens: estimateConversationTokens([...selected, currentMessage], input.instructions),
      inputTokenLimit: budget, reduced: selected.length < safe.length, historyExcludedForPrivacy: excludedForPrivacy,
    },
  };
}
