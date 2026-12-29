export type ProviderInputItem = ProviderMessage | Record<string, unknown>;
export interface AIRequest {
  userId: string;
  feature: string;
  input: string | ProviderInputItem[];
  instructions?: string;
  maxOutputTokens?: number;
  requestId?: string;
  reservationScope?: string;
}
export interface ProviderMessage { role: 'user' | 'assistant'; content: string }
export interface ProviderToolCall { callId: string; name: string; arguments: string }

export interface AIUsage {
  cachedInputTokens?: number;
  reasoningTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface AIResponse {
  requestId: string;
  provider: string;
  model: string;
  text: string;
  status: 'completed';
  usage?: AIUsage;
  durationMs: number;
  toolCalls?: ProviderToolCall[];
  providerItems?: unknown[];
}

export interface ProviderRequest {
  diagnostic: import('./diagnostics').Diagnostic;
  capture: (receipt: import('./usage/tracking').Receipt) => void;
  format?: { name: string; schema: import('zod').ZodObject };
  model: string;
  instructions?: string;
  input: string | ProviderInputItem[];
  maxOutputTokens: number;
  tools?: Array<{ type: 'function'; name: string; description: string; parameters: Record<string, unknown>; strict: boolean }>;
}

export interface AIProvider {
  readonly name: string;
  generate(request: ProviderRequest, signal?: AbortSignal): Promise<Pick<AIResponse, 'text' | 'usage' | 'toolCalls' | 'providerItems'>>;
}
