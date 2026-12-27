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
  port: getPort(),
  frontendOrigin: getFrontendOrigin(),
  jwtIssuer: process.env.JWT_ISSUER?.trim() || undefined,
  jwtAudience: process.env.JWT_AUDIENCE?.trim() || undefined,
  jwtSecret: getJwtSecret(),
  accessTokenSeconds: 15 * 60,
  production: process.env.NODE_ENV === 'production',
  databaseUrl: getDatabaseUrl(),
};
