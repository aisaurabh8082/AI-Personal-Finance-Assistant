import type { AIUsage } from './types';

const messages = {
  AI_INSIGHTS_MINUTE_LIMIT: 'Minute request limit reached.',
  AI_INSIGHTS_DAY_LIMIT: 'Daily request limit reached.',
  AI_GENERATION_IN_PROGRESS: 'A generation is already running.',
  AI_TOKEN_LIMIT_EXCEEDED: 'Token allowance exceeded.',
  AI_SPENDING_LIMIT_EXCEEDED: 'Estimated spending allowance exceeded.',
  AI_PRICING_UNAVAILABLE: 'Required estimated pricing is unavailable.',
  AI_USAGE_UNRESOLVED: 'Prior provider consumption needs review.',
  AI_INPUT_GUARDRAIL_REJECTED: 'The input failed a safety check.',
  AI_OUTPUT_GUARDRAIL_REJECTED: 'The response failed a safety check.',
  AI_CONTEXT_TOO_LARGE: 'The financial context exceeds the input limit.',
  AI_CONTEXT_CHANGED: 'The financial data or settings changed. Request a new analysis.',
  AI_CIRCUIT_OPEN: 'The AI provider is temporarily unavailable.',
  AI_PROVIDER_UNAVAILABLE: 'The AI provider requires attention.',
  AI_INSIGHTS_BUSY: 'An insight request is already running for this account.',
  AI_INSIGHTS_CAPACITY: 'The insights service is busy. Try again shortly.',
  AI_CHAT_MINUTE_LIMIT: 'Chat request limit reached for this minute.',
  AI_CHAT_DAY_LIMIT: 'Chat request limit reached for today.',
  AI_CHAT_CONSENT_REQUIRED: 'Review and accept the chat privacy notice before sending a message.',
  AI_CHAT_GENERATION_IN_PROGRESS: 'A chat response is already being generated for this conversation.',
  AI_CHAT_REQUEST_CONFLICT: 'This request ID was already used for a different chat message.',
  AI_CHAT_REQUEST_FAILED: 'This request has already finished. Submit a new message to try again.',
  AI_CHAT_ABANDONED: 'The earlier chat request could not be confirmed. Review usage before retrying.',
  AI_INSIGHTS_INVALID_REQUEST: 'Check the template, reporting period and dates.',
  AI_CONTEXT_FAILED: 'Financial data could not be prepared. Please try again later.',
  AI_STRUCTURED_NOT_CONFIGURED: 'The structured output budget is missing or invalid.',
  AI_UNSUPPORTED_STRUCTURED_MODEL: 'The configured model is not approved for structured outputs.',
  AI_UNSUPPORTED_SCHEMA: 'Unsupported response schema.',
  AI_SCHEMA_VERSION: 'Unsupported response schema version.',
  AI_INVALID_JSON: 'Invalid structured JSON.',
  AI_SCHEMA_INVALID: 'Response does not match the registered schema.',
  AI_UNKNOWN_EVIDENCE: 'Evidence is unavailable for this request.',
  AI_BUSINESS_RULE: 'Financial consistency checks failed.',
  AI_OUTPUT_LIMIT: 'Structured output token budget is insufficient or exceeded.',
  AI_UNSUPPORTED_TEMPLATE: 'Unsupported financial prompt template.',
  AI_INVALID_CONTEXT: 'Invalid financial context.',
  AI_MISSING_CONTEXT: 'A required financial section is unavailable.',
  AI_INCOMPATIBLE_SCHEMA: 'Unsupported financial context version.',
  AI_PROMPT_TOO_LARGE: 'The required prompt exceeds the configured limit.',
  AI_INVALID_PROMPT_OPTIONS: 'Invalid financial prompt options.',
  AI_PROMPT_FAILED: 'Could not build the financial prompt.',
  AI_TRACKING_FAILED: 'Usage recording unavailable. Check request history before trying again.',
  AI_DISABLED: 'OpenAI is disabled.',
  AI_NOT_CONFIGURED: 'Check backend OpenAI settings.',
  AI_INVALID_REQUEST: 'Invalid AI request.',
  AI_INVALID_API_KEY: 'Check the backend OpenAI API key.',
  AI_INSUFFICIENT_QUOTA: 'Check OpenAI quota and billing.',
  AI_RATE_LIMITED: 'OpenAI rate limit reached. Try again later.',
  AI_MODEL_UNAVAILABLE: 'Check the configured model and project access.',
  AI_TIMEOUT: 'OpenAI did not respond in time.',
  AI_NETWORK_ERROR: 'Could not reach OpenAI.',
  AI_EMPTY_RESPONSE: 'No text was returned.',
  AI_INCOMPLETE_RESPONSE: 'OpenAI did not complete the response.',
  AI_REFUSAL: 'The provider declined the request.',
  AI_CANCELLED: 'AI request cancelled.',
  AI_DATABASE_SCHEMA: 'AI database migrations are required.',
  AI_INTERNAL_ERROR: 'Internal AI processing failed. Check usage before trying again.',
  AI_SCHEMA_CONFIGURATION: 'Structured output configuration is invalid.',
  AI_ACCESS_DENIED: 'The configured project lacks provider permission.',
  AI_PROVIDER_ERROR: 'AI request failed.',
};

export type AIErrorCode = keyof typeof messages;

export interface ValidationDetails {
  validationStage: 'json' | 'schema' | 'evidence' | 'financial_consistency' | 'output_guardrail';
  validationRule: string;
  fieldPath: string;
  evidenceId?: string;
  expectedType: string;
  receivedType: string;
  mismatchCategory: string;
  failureCount: number;
}

export class AIError extends Error {
  validation?: ValidationDetails;
  constructor(
    readonly code: AIErrorCode,
    readonly usage?: AIUsage,
    readonly temporary = false,
    readonly retryAfter?: number,
  ) {
    super(messages[code]);
  }
}

export type FinancialRule =
  'zero_savings' |
  'guarantee' |
  'unsafe_prose' |
  'unsupported_claim' |
  'zero_income' |
  'deficit_conflict' |
  'nondeficit_conflict' |
  'missing_comparison' |
  'recurring_history' |
  'anomaly_history' |
  'missing_budget' |
  'missing_goals' |
  'duplicate_evidence' |
  'category_mismatch' |
  'critical_severity' |
  'positive_severity' |
  'savings_evidence' |
  'budget_direction' |
  'budget_category' |
  'activity' |
  'trend_evidence' |
  'empty_result' |
  'duplicate_insight';

export class FinancialRuleError extends AIError {
  constructor(readonly rule: FinancialRule, usage?: AIUsage) {
    super('AI_BUSINESS_RULE', usage);
  }
}
