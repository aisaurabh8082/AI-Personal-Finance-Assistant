import 'dotenv/config';
import { z } from 'zod';

const outputLimit = z.coerce.number().int().positive().default(100);
const settings = z.object({
  OPENAI_API_KEY: z.string().trim().min(1),
  OPENAI_MODEL: z.string().trim().min(1),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().positive().max(2147483647).default(30000),
  OPENAI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(0),
  OPENAI_MAX_OUTPUT_TOKENS: outputLimit,
});

export function readOpenAIConfig(env: NodeJS.ProcessEnv) {
  const enabled = z.enum(['true', 'false']).default('false').safeParse(env.OPENAI_ENABLED);
  const parsed = settings.safeParse(env);
  return {
    enabled: enabled.data === 'true',
    outputLimit: outputLimit.safeParse(env.OPENAI_MAX_OUTPUT_TOKENS).data,
    structuredLimit: z.coerce.number().int().min(1600).max(4096)
      .safeParse(env.OPENAI_STRUCTURED_MAX_OUTPUT_TOKENS).data,
    settings: enabled.success && parsed.success ? parsed.data : undefined,
  };
}

function getPort(): number {
  const port = Number(process.env.PORT ?? 5000);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  return port;
}

function getDatabaseUrl(): string {
  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (!databaseUrl) {
    throw new Error('DATABASE_URL must be configured.');
  }

  return databaseUrl;
}

function getJwtSecret(): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret) || new Set(secret.toLowerCase()).size < 8) {
    throw new Error('JWT_SECRET must contain 32 random bytes encoded as 64 hex characters.');
  }
  return Buffer.from(secret, 'hex');
}

function getFrontendOrigin(): string {
  const origin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173';
  if (!/^https?:\/\//.test(origin) || URL.parse(origin)?.origin !== origin) {
    throw new Error('FRONTEND_ORIGIN must be a single HTTP or HTTPS origin.');
  }
  return origin;
}

export const config = {
  openai: readOpenAIConfig(process.env),
  insights: {
    perMinute: z.coerce.number().int().min(1).max(1000).catch(3).parse(process.env.AI_INSIGHTS_PER_MINUTE),
    perDay: z.coerce.number().int().min(1).max(10000).catch(20).parse(process.env.AI_INSIGHTS_PER_DAY),
    concurrency: z.coerce.number().int().min(1).max(100).catch(5).parse(process.env.AI_INSIGHTS_CONCURRENCY),
  },
  chatMessageMaxLength: z.coerce.number().int().min(1).max(100000)
    .default(20000).parse(process.env.CHAT_MESSAGE_MAX_LENGTH),
  chatContext: {
    maxMessages: z.coerce.number().int().min(2).max(100).default(20).parse(process.env.CHAT_CONTEXT_MAX_MESSAGES),
    maxInputTokens: z.coerce.number().int().min(500).max(32000).default(4000).parse(process.env.CHAT_CONTEXT_MAX_INPUT_TOKENS),
    tokenSafetyMargin: z.coerce.number().int().min(0).max(2000).default(300).parse(process.env.CHAT_CONTEXT_TOKEN_SAFETY_MARGIN),
    summarizationEnabled: z.enum(['true','false']).default('false').parse(process.env.CHAT_SUMMARIZATION_ENABLED),
    summaryTriggerTokens: z.coerce.number().int().min(500).max(32000).default(4000).parse(process.env.CHAT_SUMMARY_TRIGGER_TOKENS),
    summaryMaxTokens: z.coerce.number().int().min(100).max(2000).default(500).parse(process.env.CHAT_SUMMARY_MAX_TOKENS),
    recentMessagesLimit: z.coerce.number().int().min(2).max(50).default(10).parse(process.env.CHAT_RECENT_MESSAGES_LIMIT),
  },
  chatTools: {
    enabled: z.enum(['true','false']).default('false').parse(process.env.CHAT_TOOLS_ENABLED),
    maxCalls: z.coerce.number().int().min(1).max(20).default(5).parse(process.env.CHAT_MAX_TOOL_CALLS),
    maxRounds: z.coerce.number().int().min(1).max(10).default(3).parse(process.env.CHAT_MAX_TOOL_ROUNDS),
    maxRequests: z.coerce.number().int().min(1).max(10).default(4).parse(process.env.CHAT_MAX_PROVIDER_REQUESTS),
    timeoutMs: z.coerce.number().int().min(100).max(30000).default(5000).parse(process.env.CHAT_TOOL_TIMEOUT_MS),
  },
  chat: {
    maxOutputTokens: z.coerce.number().int().min(1).max(4096)
      .default(1000).parse(process.env.AI_CHAT_MAX_OUTPUT_TOKENS),
    perMinute: z.coerce.number().int().min(1).max(1000)
      .default(5).parse(process.env.AI_CHAT_PER_MINUTE),
    perDay: z.coerce.number().int().min(1).max(10000)
      .default(20).parse(process.env.AI_CHAT_PER_DAY),
    simpleOutputTokens: z.coerce.number().int().min(256).max(4096).default(1024).parse(process.env.AI_CHAT_SIMPLE_OUTPUT_TOKENS),
    analysisOutputTokens: z.coerce.number().int().min(256).max(4096).default(2048).parse(process.env.AI_CHAT_ANALYSIS_OUTPUT_TOKENS),
    comprehensiveOutputTokens: z.coerce.number().int().min(256).max(4096).default(4096).parse(process.env.AI_CHAT_COMPREHENSIVE_OUTPUT_TOKENS),
  },
  port: getPort(),
  frontendOrigin: getFrontendOrigin(),
  jwtIssuer: process.env.JWT_ISSUER?.trim() || undefined,
  jwtAudience: process.env.JWT_AUDIENCE?.trim() || undefined,
  jwtSecret: getJwtSecret(),
  accessTokenSeconds: 15 * 60,
  production: process.env.NODE_ENV === 'production',
  databaseUrl: getDatabaseUrl(),
};
