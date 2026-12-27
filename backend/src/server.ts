import { cleanup } from './services/ai/controls/cache';
import app from './app';
import { config } from './config/env';
import { prisma } from './config/prisma';

const server = app.listen(config.port, () => {
  console.log(`Backend server listening on port ${config.port}`);
});

const sweep=setInterval(()=>void cleanup().catch(()=>console.warn('AI cache cleanup unavailable')),60000);
sweep.unref();
let isShuttingDown = false;

function shutDown(signal: string): void {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  clearInterval(sweep);
  console.log(`${signal} received. Closing the server.`);

  server.close(async (error) => {
    if (error) {
      console.error('The HTTP server did not close cleanly.');
      process.exitCode = 1;
    }

    try {
      await prisma.$disconnect();
      console.log('Prisma disconnected.');
    } catch {
      console.error('Prisma did not disconnect cleanly.');
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', () => shutDown('SIGINT'));
process.once('SIGTERM', () => shutDown('SIGTERM'));
