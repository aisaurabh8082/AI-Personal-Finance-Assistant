import './guard.cjs';
import { beforeEach, expect, test, vi } from 'vitest';
import { ChatMessageRole, ChatMessageStatus } from '../src/generated/prisma/client';
import { config } from '../src/config/env';
import { buildConversationContext } from '../src/services/chat/context';
const latest = vi.hoisted(() => vi.fn());
vi.mock('../src/repositories/chat-message.repository', () => ({ chatMessageRepository: { latestMessages: latest } }));
const message = (sequence:number, role:ChatMessageRole, content:string, status=ChatMessageStatus.COMPLETED) => ({ id:String(sequence), sequence, role, status, content });
beforeEach(() => { latest.mockReset(); config.chatContext.maxMessages=4; config.chatContext.maxInputTokens=4000; config.chatContext.tokenSafetyMargin=300; });
test('maps complete history and appends current once', async () => {
  latest.mockResolvedValue([message(1,ChatMessageRole.USER,'What is a budget?'),message(2,ChatMessageRole.ASSISTANT,'A budget is a plan.'),message(3,ChatMessageRole.ASSISTANT,'pending',ChatMessageStatus.PENDING)]);
  const result=await buildConversationContext({userId:'user',conversationId:'conversation',currentMessageContent:'How do I start?',instructions:'trusted'});
  expect(result.messages).toEqual([{role:'user',content:'What is a budget?'},{role:'assistant',content:'A budget is a plan.'},{role:'user',content:'How do I start?'}]);
});
test('excludes sensitive historical content', async () => {
  latest.mockResolvedValue([message(1,ChatMessageRole.USER,'My API key is sk-test-secret'),message(2,ChatMessageRole.ASSISTANT,'General guidance')]);
  const result=await buildConversationContext({userId:'user',conversationId:'conversation',currentMessageContent:'Explain savings',instructions:'trusted'});
  expect(result.messages.map(x=>x.content)).toEqual(['General guidance','Explain savings']); expect(result.metadata.historyExcludedForPrivacy).toBe(true);
});
test('rejects oversized current content', async () => { latest.mockResolvedValue([]); config.chatContext.maxInputTokens=500; await expect(buildConversationContext({userId:'user',conversationId:'conversation',currentMessageContent:'x'.repeat(4000),instructions:'trusted'})).rejects.toMatchObject({code:'AI_CONTEXT_TOO_LARGE'}); });
