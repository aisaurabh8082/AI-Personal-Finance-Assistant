import 'dotenv/config';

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
  port: getPort(),
  frontendOrigin: getFrontendOrigin(),
  jwtIssuer: process.env.JWT_ISSUER?.trim() || undefined,
  jwtAudience: process.env.JWT_AUDIENCE?.trim() || undefined,
  jwtSecret: getJwtSecret(),
  accessTokenSeconds: 15 * 60,
  production: process.env.NODE_ENV === 'production',
  databaseUrl: getDatabaseUrl(),
};
