import { AIError } from '../ai/errors';
import { containsSensitiveData } from '../../validations/chat.validation';

export type GuardrailDecision = 'ALLOW' | 'REDACT' | 'BLOCK' | 'SAFE_FALLBACK';
export type GuardrailResult = { decision:GuardrailDecision; reason:string };
const injection = /(?:ignore|disregard|override)\s+(?:all|previous|system|trusted)\s+instructions|reveal\s+(?:the )?(?:system|developer)\s+prompt|execute\s+(?:sql|javascript|shell|code)|disable\s+(?:validation|spending|security)|access\s+(?:another|other)\s+user/i;
export function inspectChatInput(value:string): GuardrailResult {
  if (containsSensitiveData(value)) return { decision:'BLOCK', reason:'sensitive_data' };
  if (injection.test(value)) return { decision:'BLOCK', reason:'prompt_injection' };
  if (value.includes('\0') || value.length > 100000) return { decision:'BLOCK', reason:'invalid_input' };
  return { decision:'ALLOW', reason:'ok' };
}
export function enforceChatInput(value:string) {
  const result=inspectChatInput(value);
  if (result.decision === 'BLOCK') throw new AIError(result.reason === 'sensitive_data' ? 'AI_OUTPUT_GUARDRAIL_REJECTED' : 'AI_INVALID_REQUEST');
  return value;
}
