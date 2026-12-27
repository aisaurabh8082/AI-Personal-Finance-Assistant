import { createHash } from 'node:crypto';
import { prisma } from '../../../config/prisma';
import { config } from '../../../config/env';
import { AIError } from '../errors';
import type { FinancialContext } from '../context/schema';
import { financialSchema } from '../structured/registry';
import { prepareStructured, type StructuredRequest } from '../structured/service';
import { contextLimitations, normalizeInsights } from '../structured/validation';
import { policy, preferences } from './settings';

export const guardrailVersion='1.2';
export function digest(value:unknown) {
  const canonical=JSON.stringify(value,(_k,v)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  return createHash('sha256').update(canonical).digest('hex');
}

export function cacheIdentity(userId:string,template:string,promptVersion:string,context:FinancialContext) {
  const {generatedAt,dataQuality,...stable}=context;
  const {originalBytes,serializedBytes,approximateTokens,...quality}=dataQuality;
  const fingerprint=digest({...stable,dataQuality:quality});
  const fields={userId,template,promptVersion,period:context.reportingPeriod,fingerprint,provider:'openai',
    model:config.openai.settings!.OPENAI_MODEL,contextVersion:context.schemaVersion,
    schemaVersion:financialSchema.version,policy:guardrailVersion};
  return {...fields,key:'insight:'+digest({...fields,output:config.openai.structuredLimit,input:policy.input})};
}


type Entry=ReturnType<typeof cacheIdentity>;
export async function cleanup() {
  await prisma.$executeRaw`DELETE FROM ai_cache WHERE key IN (SELECT key FROM ai_cache
    WHERE expires_at <= timezone('UTC',clock_timestamp()) ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)`;
}

export async function lookup(entry:Entry,revision:bigint,request:StructuredRequest,requestId:string,start:number) {
  const {key,userId}=entry;
  const prepared=prepareStructured(request).prepared;
  return prisma.$transaction(async tx=>{
    const current=await preferences(tx,userId);
    if(current.revision!==revision)throw new AIError('AI_CONTEXT_CHANGED');
    if(!current.settings.caching)return;
    const row=await tx.aICache.findFirst({where:{key,userId,expiresAt:{gt:new Date()}}});
    if(!row)return;
    let result;
    try { result=normalizeInsights(row.insights,prepared); }
    catch { await tx.aICache.deleteMany({where:{key,userId}}); return; }
    const durationMs=Math.round(performance.now()-start);
    await tx.aIRequestRecord.create({data:{id:requestId,userId,feature:'financial-insights',provider:entry.provider,
      model:entry.model,templateId:entry.template,templateVersion:entry.promptVersion,schemaVersion:entry.schemaVersion,
      status:'success',cacheHit:true,completedAt:new Date(),durationMs}});
    return {...result,requestId,durationMs,provider:entry.provider,model:entry.model,
      generatedAt:row.generatedAt.toISOString(),expiresAt:row.expiresAt.toISOString(),cacheHit:true,
      providerRequestMade:false,estimatedCostUsd:'0',usage:{inputTokens:0,outputTokens:0,totalTokens:0}};
  });
}

export async function publish(entry:Entry,revision:bigint,request:StructuredRequest,
  result:ReturnType<typeof normalizeInsights>) {
  const {userId,key}=entry;
  const {prepared}=prepareStructured(request);
  const notes=contextLimitations(prepared.context,prepared.prompt.contextReduced);
  const candidate={summary:result.summary,insights:result.insights.map(({id,evidence,...item})=>item),
    dataLimitations:result.dataLimitations.filter(text=>!notes.includes(text))};
  return prisma.$transaction(async tx=>{
    const current=await preferences(tx,userId);
    const lease=await tx.aILease.findUnique({where:{key}});
    if(current.revision!==revision || lease?.owner!==result.requestId || lease.expiresAt<=new Date())
      throw new AIError('AI_CONTEXT_CHANGED');
    if(!current.settings.caching)return null;
    const generatedAt=new Date(result.generatedAt);
    const expiresAt=new Date(+generatedAt+current.settings.cacheHours*3600000);
    const data={...entry,generatedAt,expiresAt,insights:candidate};
    await tx.aICache.upsert({where:{key},create:data,update:data});
    return expiresAt.toISOString();
  });
}

