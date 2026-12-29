import { config } from '../config/env';
import { createHttpError } from '../middleware/error-handler';

export const DEFAULT_CHAT_TITLE = 'New conversation';

function isLuhnNumber(value: string) {
  const digits = value.replace(/[ -]/g, '');
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index--) {
    let digit = Number(digits[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

export function containsSensitiveData(value: string) {
  const credentialPatterns = [
    /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/,
    /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
    /\bBearer\s+[A-Za-z0-9._~+/-]{16,}/i,
    /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    /\b(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password|secret)\s*[:=]\s*["']?[\w./+=-]{8,}/i,
  ];
  const identifierPatterns = [
    /\b\d{3}-\d{2}-\d{4}\b/,
    /\b[A-Z]{5}\d{4}[A-Z]\b/,
    /\b[2-9]\d{3}[ -]\d{4}[ -]\d{4}\b/,
  ];
  const cardNumbers = value.match(/(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g) ?? [];
  return credentialPatterns.some(pattern => pattern.test(value))
    || identifierPatterns.some(pattern => pattern.test(value))
    || cardNumbers.some(isLuhnNumber);
}

export function normalizeConversationTitle(title?: string) {
  if (title === undefined) return DEFAULT_CHAT_TITLE;
  const normalized = title.trim().replace(/\s+/g, ' ');
  if (!normalized || normalized.length > 120 || normalized.includes('\0')) {
    throw createHttpError('Invalid conversation title', 400);
  }
  if (containsSensitiveData(normalized)) {
    throw createHttpError('Conversation title contains sensitive information', 400);
  }
  return normalized;
}

export function validateChatContent(content: string, allowEmpty = false) {
  if (content.includes('\0') || content.length > config.chatMessageMaxLength
      || (!allowEmpty && !content.trim()) || (allowEmpty && content.length > 0 && !content.trim())) {
    throw createHttpError('Invalid chat message content', 400);
  }
  if (containsSensitiveData(content)) {
    throw createHttpError('Chat message contains sensitive information', 400);
  }
  return content;
}
