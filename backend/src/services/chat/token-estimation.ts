import type { ProviderMessage } from '../ai/types';

/** Conservative offline estimate. Provider usage remains authoritative. */
export function estimateTokens(value: string | unknown): number {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return Math.ceil(Math.max(text.length / 3.2, Array.from(text).length / 2.8));
}
export function estimateConversationTokens(messages: ProviderMessage[], instructions = '') {
  return estimateTokens(instructions) + messages.reduce((sum, message) => sum + estimateTokens(message.content) + 4, 0) + 8;
}
export function availableInputTokens(limit:number, reservedOutput:number, safetyMargin:number, overhead=0) {
  return Math.max(1, limit - reservedOutput - safetyMargin - overhead);
}
