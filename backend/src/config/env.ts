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

export const config = {
  port: getPort(),
  frontendOrigin: 'http://localhost:5173',
  databaseUrl: getDatabaseUrl(),
};
