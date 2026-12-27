import { z } from 'zod';
import { prisma } from '../../../config/prisma';
import { Prisma, type AIPrice } from '../../../generated/prisma/client';
import type { AIUsage } from '../types';

const D = Prisma.Decimal.clone({ precision: 60 });
const rate = z.string().regex(/^\d{1,12}(\.\d{1,12})?$/);
const date = z.iso.datetime().transform(s => new Date(s));
const price = z.strictObject({
  provider: z.literal('openai'), model: z.string().regex(/^[\w.:-]{1,150}$/),
  source: z.string().trim().min(1), version: z.string().regex(/^[\w.-]{1,64}$/),
  starts: date, ends: date.optional(), input: rate, cached: rate.optional(), output: rate,
  exchange: z.strictObject({ rate: z.string().regex(/^\d{1,8}(\.\d{1,8})?$/).refine(v => +v > 0),
    source: z.string().trim().min(1), date }).optional(),
}).refine(p => (!p.ends || p.ends > p.starts) && (!p.exchange || p.exchange.date <= p.starts));

export async function registerPrice(value: unknown) {
  const { exchange, ...p } = price.parse(value);
  await prisma.$transaction(async tx => {
    // Serialize registry writers, including concurrent first versions.
    await tx.$executeRaw`LOCK TABLE ai_prices IN SHARE ROW EXCLUSIVE MODE`;
    if (await tx.aIPrice.findFirst({ where: { provider: p.provider, model: p.model,
      ...(p.ends && { starts: { lt: p.ends } }), OR: [{ ends: null }, { ends: { gt: p.starts } }] } }))
      throw Error('Overlapping price');
    await tx.aIPrice.create({ data: { ...p, ends: p.ends ?? null, cached: p.cached ?? null, fx: exchange?.rate ?? null, fxSource: exchange?.source ?? null, fxDate: exchange?.date ?? null } });
  });
}

export function effectivePrice(provider: string, model: string, at: Date) {
  return prisma.aIPrice.findFirst({ where: { provider, model, currency: 'USD', dimension: 'standard-text',
    starts: { lte: at }, OR: [{ ends: null }, { ends: { gt: at } }] } });
}

export function estimate(p: AIPrice | null, u?: AIUsage) {
  if (!p || u?.inputTokens == null || u.outputTokens == null) return;
  const input = new D(p.input.toString());
  const cached = p.cached && new D(p.cached.toString());
  if (u.inputTokens && u.cachedInputTokens == null && !cached?.eq(input)) return;
  const hits = u.cachedInputTokens ?? 0;
  if (hits > u.inputTokens || hits < 0 || (hits && !cached)) return;
  const inputUsd = input.mul(u.inputTokens - hits).plus(cached?.mul(hits) ?? 0).div(1e6);
  const outputUsd = new D(p.output.toString()).mul(u.outputTokens).div(1e6);
  const costUsd = inputUsd.plus(outputUsd);
  return { inputUsd: inputUsd.toFixed(), outputUsd: outputUsd.toFixed(), costUsd: costUsd.toFixed(),
    costInr: p.fx && costUsd.mul(p.fx.toString()).toFixed() };
}

export function combinedCost(values: (string | undefined)[]) {
  return values.length && values.every(v => v !== undefined)
    ? values.reduce((sum, v) => sum.plus(v!), new D(0)).toFixed() : null;
}

