import { readFileSync } from 'node:fs';
import { prisma } from '../config/prisma';
import { registerPrice } from '../services/ai/usage/pricing';

async function main() {
  await registerPrice(JSON.parse(readFileSync(process.argv[2]!, 'utf8')));
}
main().catch(() => {
  console.error('Check database access, price fields and overlapping dates.');
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());

