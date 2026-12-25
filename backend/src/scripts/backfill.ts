import { z } from 'zod';
import { prisma } from '../config/prisma';
import { backfill } from '../services/backfill';

async function main() {
  const [mode = '--dry-run', id, flag, ...extra] = process.argv.slice(2);
  if (!['--dry-run', '--apply'].includes(mode) || (id !== undefined && !z.uuid().safeParse(id).success)
    || (flag !== undefined && flag !== '--reviewed') || extra.length) throw Error();
  console.log(mode, await backfill(mode === '--apply', id, flag === '--reviewed'));
}

main().catch(() => {
  console.error('Backfill failed. Check arguments and database configuration.');
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
