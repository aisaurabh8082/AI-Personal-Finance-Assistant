import { config } from '../../config/env';
import { AIError } from '../ai/errors';
import { policy } from '../ai/controls/settings';
import { containsSensitiveData } from '../../validations/chat.validation';

const MAX_RESPONSE_CHARACTERS = 12000;

export function validateChatAssistantResponse(text: string) {
  const response = text.trim();
  if (!response) throw new AIError('AI_EMPTY_RESPONSE');
  if (response.length > MAX_RESPONSE_CHARACTERS || containsSensitiveData(response)) {
    throw new AIError('AI_OUTPUT_GUARDRAIL_REJECTED');
  }
  if (/\bguarantee(?:d)?\s+(?:investment\s+)?(?:returns?|profits?)\b/i.test(response)
      || /\bI\s+(?:have|just)\s+(?:transferred|paid|invested|moved)\s+(?:your|the)\b/i.test(response)
      || /\bI\s+(?:can\s+see|reviewed)\s+your\s+(?:actual\s+)?(?:balance|transactions|budget|financial\s+goals)\b/i.test(response)) {
    throw new AIError('AI_OUTPUT_GUARDRAIL_REJECTED');
  }
  return response;
}

export function chatOutputTokenLimit() {
  return Math.min(
    config.chat.maxOutputTokens,
    policy.output,
    config.openai.settings?.OPENAI_MAX_OUTPUT_TOKENS ?? config.chat.maxOutputTokens,
  );
}

export function chatOutputTokenLimitFor(content: string) {
  const normalized = content.toLowerCase();
  const requested = /comprehensive|complete|full summary|overall finances|financial summary/.test(normalized) ? config.chat.comprehensiveOutputTokens
    : /budget|goal|saving|chart|visuali[sz]|analysis/.test(normalized) ? config.chat.analysisOutputTokens
    : config.chat.simpleOutputTokens;
  return Math.min(requested, chatOutputTokenLimit());
}
