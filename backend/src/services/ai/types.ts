export interface AIRequest {
  userId: string;
  feature: string;
  input: string;
  instructions?: string;
  maxOutputTokens?: number;
  requestId?: string;
}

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
}

export interface ProviderRequest {
  diagnostic: import('./diagnostics').Diagnostic;
  capture: (receipt: import('./usage/tracking').Receipt) => void;
  format?: { name: string; schema: import('zod').ZodObject };
  model: string;
  instructions?: string;
  input: string;
  maxOutputTokens: number;
}

export interface AIProvider {
  readonly name: string;
  generate(request: ProviderRequest, signal?: AbortSignal): Promise<Pick<AIResponse, 'text' | 'usage'>>;
}
