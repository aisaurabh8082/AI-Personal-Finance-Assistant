import { PublicApiError } from '../middleware/error-handler';
import { generateText } from './ai/ai.service';
import { config } from '../config/env';
import { AIError, type AIErrorCode } from './ai/errors';

// Preserve the original HTTP contract independently of the internal provider codes.
const connectionErrors: Partial<Record<AIErrorCode, [number, string]>> = {
  AI_DISABLED: [503, 'AI_DISABLED'],
  AI_NOT_CONFIGURED: [503, 'AI_NOT_CONFIGURED'],
  AI_INVALID_API_KEY: [502, 'OPENAI_INVALID_KEY'],
  AI_INSUFFICIENT_QUOTA: [503, 'OPENAI_QUOTA'],
  AI_RATE_LIMITED: [429, 'OPENAI_RATE_LIMIT'],
  AI_ACCESS_DENIED: [502,'OPENAI_MODEL_UNAVAILABLE'],
  AI_DATABASE_SCHEMA: [503,'AI_DATABASE_SCHEMA'],
  AI_MODEL_UNAVAILABLE: [502, 'OPENAI_MODEL_UNAVAILABLE'],
  AI_TIMEOUT: [504, 'OPENAI_TIMEOUT'],
  AI_NETWORK_ERROR: [502, 'OPENAI_NETWORK'],
  AI_INCOMPLETE_RESPONSE: [502, 'OPENAI_INCOMPLETE'],
};

export async function testConnection(userId: string) {
  try {
    const result = await generateText({
      userId, feature: 'connection-test',
      maxOutputTokens: Math.min(100, config.openai.outputLimit ?? 100),
      input: 'Reply with the single word CONNECTED.',
    });
    if (result.text !== 'CONNECTED')
      throw new PublicApiError(502, 'OPENAI_INVALID_RESPONSE', 'Expected CONNECTED from OpenAI.');
    return {
      connected: true, model: result.model, text: result.text, responseTimeMs: result.durationMs,
      inputTokens: result.usage?.inputTokens ?? null,
      outputTokens: result.usage?.outputTokens ?? null,
      totalTokens: result.usage?.totalTokens ?? null,
    };
  } catch (error) {
    if (!(error instanceof AIError)) throw error;
    const mapped = connectionErrors[error.code];
    if (mapped) throw new PublicApiError(mapped[0], mapped[1], error.message);
    if (error.code === 'AI_EMPTY_RESPONSE' || error.code === 'AI_REFUSAL')
      throw new PublicApiError(502, 'OPENAI_INVALID_RESPONSE', 'Expected CONNECTED from OpenAI.');
    throw new PublicApiError(502, 'OPENAI_ERROR', 'OpenAI connection test failed.');
  }
}
