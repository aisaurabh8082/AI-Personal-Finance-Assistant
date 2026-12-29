import { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../../config/prisma';
import { config } from '../../../config/env';
import { AIError, type AIErrorCode } from '../errors';
import { estimate } from '../usage/pricing';
import { boundaries, D, globalLimits, maximum, policy, preferences, type Tx } from './settings';

async function usage(tx:Tx, now:Date, userId?:string) {
  const {day,month}=boundaries(now);
  // A reservation replaces its actuals until settlement. Include pre-migration attempts too.
  const rows=await tx.$queryRaw<{today:boolean; tokens:number; usd:string; unknown:number; calls:number; pending:number; unbounded:number}[]>`
    WITH charges AS (
      SELECT r.created_at >= ${day.toISOString()}::timestamp AS today,
        CASE WHEN b.state IN ('active','unknown') THEN greatest(b.tokens,sum(a.total_tokens)) ELSE sum(a.total_tokens) END tokens,
        CASE WHEN b.state IN ('active','unknown') THEN greatest(b.usd,sum(a.cost_usd)) ELSE sum(a.cost_usd) END usd,
        CASE WHEN b.state='unknown' THEN true WHEN b.state='active' THEN b.usd IS NULL
          ELSE count(a.cost_usd)<count(a.id) END AS missing,
        CASE WHEN b.state IS NULL THEN count(a.total_tokens)<count(a.id) ELSE false END AS missing_tokens,
        b.state IN ('active','unknown') AS held
      FROM ai_requests r LEFT JOIN ai_reservations b ON b.request_id=r.id
      LEFT JOIN ai_attempts a ON a.request_id=r.id
      WHERE r.created_at >= ${month.toISOString()}::timestamp
        ${userId?Prisma.sql`AND r.user_id=${userId}::uuid`:Prisma.empty}
      GROUP BY r.id,b.request_id HAVING count(a.id)>0 OR b.request_id IS NOT NULL
    ) SELECT today,sum(tokens)::float8 tokens,coalesce(sum(usd),0)::text usd,
      count(*) FILTER(WHERE missing)::int AS unknown,count(*)::int calls,
      count(*) FILTER(WHERE held)::int pending,count(*) FILTER(WHERE missing_tokens)::int AS unbounded
      FROM charges GROUP BY today`;
  function sum(daily:boolean){
    const selected=rows.filter(r=>!daily || r.today);
    return selected.reduce((a,r)=>({tokens:a.tokens+(r.tokens??0),usd:new D(a.usd).plus(r.usd).toFixed(),
      generations:a.generations+r.calls,unknown:a.unknown+r.unknown,pending:a.pending+r.pending,
      unbounded:a.unbounded+r.unbounded}),{tokens:0,usd:'0',generations:0,unknown:0,pending:0,unbounded:0});
  }
  return {daily:sum(true),monthly:sum(false)};
}

export async function allowance(userId:string) {
  return prisma.$transaction(async tx=>{
    const {settings}=await preferences(tx,userId);
    const used=await usage(tx,new Date(),userId);
    return {...used,remainingGenerations:Math.max(0,settings.dailyGenerations-used.daily.generations)};
  });
}

function check(used:Awaited<ReturnType<typeof usage>>, limits:typeof maximum,tokens:number,cost:string|null) {
  if(used.daily.generations>=limits.dailyGenerations) {
    const now=new Date();
    throw new AIError('AI_RATE_LIMITED',undefined,false,Math.ceil((+boundaries(now).day+86400000-+now)/1000));
  }
  if(used.monthly.unbounded) throw new AIError('AI_USAGE_UNRESOLVED');
  for(const interval of ['daily','monthly'] as const){
    if(used[interval].tokens+tokens>limits[`${interval}Tokens`]) throw new AIError('AI_TOKEN_LIMIT_EXCEEDED');
    const cap=limits[`${interval}Usd`];
    if(cap===null) continue;
    if(!cost) throw new AIError('AI_PRICING_UNAVAILABLE');
    if(used[interval].unknown) throw new AIError('AI_USAGE_UNRESOLVED');
    if(new D(used[interval].usd).plus(cost).gt(cap)) throw new AIError('AI_SPENDING_LIMIT_EXCEEDED');
  }
}

export interface Plan {key:string; input:number; output:number; revision?:bigint;refresh?:boolean;started?:Date}
export async function reserve(tx:Tx,id:string,plan:Plan) {
  // Serialize short admissions and settlements across all server instances.
  await tx.$executeRaw`LOCK TABLE ai_reservations IN SHARE ROW EXCLUSIVE MODE`;
  const now=new Date();
  const {userId,provider,model,createdAt}=await tx.aIRequestRecord.findUniqueOrThrow({where:{id}});
  const {settings,revision}=await preferences(tx,userId);
  if(plan.revision!==undefined && revision!==plan.revision) throw new AIError('AI_CONTEXT_CHANGED');
  if(createdAt<boundaries(now).day) throw new AIError('AI_CONTEXT_CHANGED');
  if(plan.input>policy.input) throw new AIError('AI_CONTEXT_TOO_LARGE');
  if(plan.output>policy.output) throw new AIError('AI_TOKEN_LIMIT_EXCEEDED');
  // A miss may have waited for another worker to publish and release its lease.
  if(plan.revision!==undefined && !plan.refresh && settings.caching &&
    await tx.aICache.findFirst({where:{key:plan.key,userId,expiresAt:{gt:now}}}))
    throw new AIError('AI_GENERATION_IN_PROGRESS');
  if(plan.started && await tx.aIReservation.findFirst({where:{key:plan.key,state:'settled',
    request:{completedAt:{gt:plan.started}}}})) throw new AIError('AI_GENERATION_IN_PROGRESS');
  const current=await tx.aILease.findUnique({where:{key:plan.key}});
  if(current && current.expiresAt>now) throw new AIError('AI_GENERATION_IN_PROGRESS');
  if(await tx.aIReservation.findFirst({where:{key:plan.key,state:{in:['unknown','active']}}}))
    throw new AIError('AI_USAGE_UNRESOLVED');
  const live={expiresAt:{gt:now}};
  if(await tx.aILease.count({where:{...live,reservation:{request:{userId}}}})>=policy.concurrency)
    throw new AIError('AI_GENERATION_IN_PROGRESS');
  if(await tx.aILease.count({where:live})>=config.insights.concurrency) throw new AIError('AI_INSIGHTS_CAPACITY');
  const price=await tx.aIPrice.findFirst({where:{provider,model:model!,dimension:'standard-text',currency:'USD',
    starts:{lte:now},OR:[{ends:null},{ends:{gt:now}}]}});
  const tokens=plan.input+plan.output;
  const usd=estimate(price,{inputTokens:plan.input,cachedInputTokens:price?.cached?.gt(price.input)?plan.input:0,
    outputTokens:plan.output})?.costUsd??null;
  check(await usage(tx,now,userId),settings,tokens,usd);
  check(await usage(tx,now),globalLimits,tokens,usd);
  const circuit=await tx.aICircuit.upsert({where:{provider},create:{provider},update:{}});
  const expiresAt=new Date(+now+(config.openai.settings?.OPENAI_TIMEOUT_MS??30000)+30000);
  if(circuit.state!=='CLOSED'){
    if(circuit.until && circuit.until>now)
      throw new AIError('AI_CIRCUIT_OPEN',undefined,false,Math.ceil((+circuit.until-+now)/1000));
    await tx.aICircuit.update({where:{provider},data:{state:'HALF_OPEN',trial:id,until:expiresAt}});
  }
  await tx.aIReservation.create({data:{requestId:id,key:plan.key,tokens,usd}});
  await tx.aILease.upsert({where:{key:plan.key},create:{key:plan.key,owner:id,expiresAt},update:{owner:id,expiresAt}});
}

export async function settle(tx:Tx,id:string,code:AIErrorCode|undefined,retryAfter?:number) {
  await tx.$executeRaw`LOCK TABLE ai_reservations IN SHARE ROW EXCLUSIVE MODE`;
  const hold=await tx.aIReservation.findUnique({where:{requestId:id}});
  if(!hold)return;
  const attempts=await tx.aIAttempt.findMany({where:{requestId:id}, orderBy:{number:'asc'}});
  if (!attempts.length) throw new AIError('AI_USAGE_UNRESOLVED');
  const unknown=attempts.some(attempt => attempt.totalTokens===null || attempt.inputTokens===null || attempt.outputTokens===null
    || attempt.totalTokens!==attempt.inputTokens!+attempt.outputTokens! || (hold.usd!==null && attempt.costUsd===null));
  await tx.aIReservation.update({where:{requestId:id},data:{state:unknown?'unknown':'settled'}});
  if(code || !hold.key.startsWith('insight:')) await tx.aILease.deleteMany({where:{owner:id}});
  const where={provider:attempts[0]!.provider};
  const c=await tx.aICircuit.findUniqueOrThrow({where});
  if(c.state!=='CLOSED' && c.trial!==id)return;
  const hard=['AI_INVALID_API_KEY','AI_ACCESS_DENIED','AI_INSUFFICIENT_QUOTA','AI_MODEL_UNAVAILABLE'].includes(code??'');
  const failed=hard || ['AI_TIMEOUT','AI_NETWORK_ERROR','AI_PROVIDER_UNAVAILABLE','AI_PROVIDER_ERROR','AI_RATE_LIMITED'].includes(code??'');
  const failures=failed?c.failures+1:code==='AI_CANCELLED'?c.failures:0;
  const open=hard || code==='AI_RATE_LIMITED' || (failed && (failures>=policy.failures || c.state==='HALF_OPEN'));
  const seconds=Math.max(policy.cooldown,retryAfter??0,hard?300:0);
  await tx.aICircuit.update({where,data:{failures,state:open?'OPEN':'CLOSED',trial:null,
    until:open?new Date(Date.now()+seconds*1000):null}});
}

