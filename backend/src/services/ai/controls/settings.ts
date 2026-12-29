import { z } from 'zod';
import { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../../config/prisma';
import { config } from '../../../config/env';
import { AIError, type AIErrorCode } from '../errors';
import { createHttpError } from '../../../middleware/error-handler';

export type Tx = Prisma.TransactionClient;
export const D = Prisma.Decimal.clone({precision:60});
const integer = (key:string, fallback:number, max=2147483647) =>
  z.coerce.number().int().positive().max(max).default(fallback).parse(process.env['AI_'+key]);
const money = z.string().regex(/^\d{1,10}(\.\d{1,12})?$/);
const usd = (key:string) => money.nullable().parse(process.env['AI_'+key+'_USD'] ?? null);
export const policy = {
  input:integer('MAX_INPUT_TOKENS',16000,32000), output:integer('MAX_OUTPUT_TOKENS',4096,4096),
  concurrency:integer('USER_CONCURRENCY',1,10), failures:integer('CIRCUIT_FAILURES',5),
  cooldown:integer('CIRCUIT_SECONDS',60,86400), cacheHours:integer('CACHE_HOURS',24,168),
};
export const maximum = {
  dailyTokens:integer('DAILY_TOKENS',50000), monthlyTokens:integer('MONTHLY_TOKENS',500000),
  dailyGenerations:integer('DAILY_GENERATIONS',20), dailyUsd:usd('DAILY'), monthlyUsd:usd('MONTHLY'),
};
export const globalLimits = {
  dailyTokens:integer('APP_DAILY_TOKENS',5000000), monthlyTokens:integer('APP_MONTHLY_TOKENS',50000000),
  dailyGenerations:integer('APP_DAILY_GENERATIONS',2000), dailyUsd:usd('APP_DAILY'), monthlyUsd:usd('APP_MONTHLY'),
};
export const patchSchema = z.strictObject({
  caching:z.boolean(), cacheHours:z.number().int().min(1).max(policy.cacheHours),
  dailyTokens:z.number().int().min(0).max(maximum.dailyTokens),
  monthlyTokens:z.number().int().min(0).max(maximum.monthlyTokens),
  dailyGenerations:z.number().int().min(0).max(maximum.dailyGenerations),
  dailyUsd:money.nullable().refine(v=>maximum.dailyUsd===null || (v!==null && new D(v).lte(maximum.dailyUsd))),
  monthlyUsd:money.nullable().refine(v=>maximum.monthlyUsd===null || (v!==null && new D(v).lte(maximum.monthlyUsd))),
}).partial();

// Older preferences can outlive a reduction in a server ceiling.
function bounded(value:unknown) {
  const stored=z.record(z.string(),z.unknown()).parse(value);
  for(const [key,cap] of Object.entries({...maximum,cacheHours:policy.cacheHours})){
    const v=stored[key];
    if(v===undefined || cap===null)continue;
    if(typeof cap==='number' && typeof v==='number') stored[key]=Math.min(v,cap);
    if(typeof cap==='string' && (v===null || new D(money.parse(v)).gt(cap))) stored[key]=cap;
  }
  return patchSchema.parse(stored);
}

export async function preferences(tx:Tx,userId:string) {
  const row=await tx.aIPreference.upsert({where:{userId},create:{userId},update:{revision:{increment:0}}});
  const overrides=bounded(row.settings);
  return {revision:row.revision,settings:{...maximum,caching:true,cacheHours:policy.cacheHours,...overrides} as typeof maximum & {caching:boolean;cacheHours:number}};
}

export async function change(userId:string, patch?:z.infer<typeof patchSchema>, clear=false) {
  return prisma.$transaction(async tx=>{
    const current=await preferences(tx,userId);
    if(patch || clear){
      const row=await tx.aIPreference.findUniqueOrThrow({where:{userId}});
      await tx.aIPreference.update({where:{userId},data:{revision:{increment:1},
        settings:JSON.parse(JSON.stringify({...bounded(row.settings),...patch}))}});
      await tx.aICache.deleteMany({where:{userId}});
    }
    return {settings:{...current.settings,...patch},maximum:{...maximum,cacheHours:policy.cacheHours},guardrails:true};
  });
}

export function boundaries(now:Date) {
  const offset=19800000;
  const local=new Date(+now+offset);
  const day=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate())-offset);
  const month=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),1)-offset);
  return {day,month};
}

export async function admitWithinTransaction(
  tx:Tx,
  userId:string,
  rates:{perMinute:number;perDay:number},
  codes:{minute:AIErrorCode;day:AIErrorCode},
  requireChatConsent=false,
) {
  const users=await tx.$queryRaw<{id:string}[]>`SELECT id FROM users WHERE id=${userId}::uuid FOR UPDATE`;
  if(!users.length)throw createHttpError('Authentication required',401);
  if(requireChatConsent){
    const preference=await tx.aIPreference.findUnique({where:{userId},select:{chatConsentAt:true}});
    if(!preference?.chatConsentAt)throw new AIError('AI_CHAT_CONSENT_REQUIRED');
  }
  const pref=await preferences(tx,userId);
  const now=new Date();
  const {day}=boundaries(now);
  for(const [window,limit,nextReset,code] of [
    ['minute',rates.perMinute,new Date(+now+60000),codes.minute],
    ['day',rates.perDay,new Date(+day+86400000),codes.day],
  ] as const){
    const where={userId_window:{userId,window}};
    const row=await tx.aIRate.findUnique({where});
    const reset=row && row.reset>now ? row.reset : nextReset;
    const count=row && row.reset>now ? row.count+1 : 1;
    if(count>limit) throw new AIError(code,undefined,false,Math.ceil((+reset-+now)/1000));
    await tx.aIRate.upsert({where,create:{userId,window,count,reset},update:{count,reset}});
  }
  return pref;
}

export async function admit(userId:string) {
  return prisma.$transaction(tx=>admitWithinTransaction(tx,userId,config.insights,{
    minute:'AI_INSIGHTS_MINUTE_LIMIT',day:'AI_INSIGHTS_DAY_LIMIT',
  }));
}

export async function admitChatWithinTransaction(tx:Tx,userId:string) {
  return admitWithinTransaction(tx,userId,config.chat,{
    minute:'AI_CHAT_MINUTE_LIMIT',day:'AI_CHAT_DAY_LIMIT',
  },true);
}

