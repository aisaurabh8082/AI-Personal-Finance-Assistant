import 'dotenv/config';

function getPort(): number {
  const port = Number(process.env.PORT ?? 5000);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  return port;
}

export const config = {
  port: getPort(),
  frontendOrigin: 'http://localhost:5173',
};
