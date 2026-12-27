import {Diagnostic,internalFailure} from '../diagnostics';
import { prisma } from '../../../config/prisma';
import { admit } from '../controls/settings';
import { allowance } from '../controls/budget';
import { cacheIdentity, cleanup, lookup, publish } from '../controls/cache';
import { skipped } from '../usage/tracking';
import { randomUUID } from 'node:crypto';
import { config } from '../../../config/env';
import { generateStructured } from '../ai.service';
import { buildFinancialContext } from '../context/financial-context';
import { ContextError } from '../context/schema';
import { AIError } from '../errors';
import { getTemplate } from '../prompts/registry';
import { financialSchema } from '../structured/registry';
import { contextLimitations, disclaimer } from '../structured/validation';
import { missingData } from './availability';
import { insightStatus, parseRequest } from './request';



export async function generateFinancialInsights(userId: string, input: unknown, options: { signal?: AbortSignal } = {}) {
  const started=new Date();
  const start = performance.now();
  const requestId = randomUUID();
  const { template, analytics, forceRefresh } = parseRequest(input);
  const { version } = getTemplate(template);
  const elapsed = () => Math.round(performance.now() - start);
  const event = { event: 'insights', requestId, feature: 'financial-insights', template, templateVersion: version };
  const model = config.openai.settings?.OPENAI_MODEL;
  const identity = { id: requestId, userId, provider: 'openai', ...(model && { model }),
    feature: event.feature, templateId: template, templateVersion: version, schemaVersion: financialSchema.version };
  const diagnostic=new Diagnostic(requestId,model,config.openai.structuredLimit);
  diagnostic.stage='admission';
  let delegated = false;
  let dispatched = false;
  try {
    const {settings,revision}=await admit(userId);
    const { reason } = insightStatus();
    if (reason) throw new AIError(reason);
    diagnostic.stage='cache_cleanup';
    await cleanup();
    if (options.signal?.aborted) throw new AIError('AI_CANCELLED');
    diagnostic.stage='context';
    const context = await buildFinancialContext(userId, analytics);
    if (options.signal?.aborted) throw new AIError('AI_CANCELLED');
    const guidance = missingData(template, context);
    const { originalBytes, serializedBytes, approximateTokens, ...dataQuality } = context.dataQuality;
    const common = {
      financialSummary: context.financialSummary,
      contextSchemaVersion: context.schemaVersion,
      goalSnapshotDate: template === 'FINANCIAL_GOALS' || template === 'COMPREHENSIVE_INSIGHTS'
        ? context.financialGoals?.snapshotDate ?? null : null,
      dataQuality,
    };
    if (guidance) {
      const durationMs = elapsed();
      delegated = true;
      diagnostic.stage='record_insufficient';
      await skipped(identity, durationMs);
      console.info(JSON.stringify({ ...event, status: 'INSUFFICIENT_DATA', durationMs }));
      return {
        ...common, requestId, status: 'INSUFFICIENT_DATA' as const, source: 'SYSTEM' as const,
        providerRequestMade: false, provider: null, model: null, templateId: template,
        templateVersion: version, schemaVersion: financialSchema.version,
        reportingPeriod: context.reportingPeriod, generatedAt: new Date().toISOString(),
        summary: guidance, insights: [], recommendations: [guidance],
        dataLimitations: [...new Set([...contextLimitations(context), guidance])], disclaimer, durationMs,
      };
    }
    diagnostic.stage='cache_lookup';
    const entry=cacheIdentity(userId,template,version,context);
    const request={userId,templateId:template,context,requestId,fence:{key:entry.key,revision,refresh:forceRefresh,started}};
    const hit=settings.caching && !forceRefresh ? await lookup(entry,revision,request,requestId,start):undefined;
    delegated=true;
    dispatched=!hit;
    diagnostic.stage='generation';
    const result=hit ?? await generateStructured(request,financialSchema,options.signal);
    diagnostic.stage='cache_publish';
    const expiresAt=hit?hit.expiresAt:await publish(entry,revision,request,result);
    diagnostic.stage='allowance';
    const {remainingGenerations}=await allowance(userId);
    const durationMs = elapsed();
    console.info(JSON.stringify({ ...event, status: 'GENERATED', durationMs }));
    return {
      ...common, ...result, status: 'GENERATED' as const, source: 'AI' as const, providerRequestMade: !hit,cacheHit:!!hit,expiresAt,remainingGenerations,
      recommendations: result.insights.map(item => item.recommendation), durationMs,
    };
  } catch (error) {
    const failure=internalFailure(error,error instanceof ContextError?'AI_CONTEXT_FAILED':'AI_INTERNAL_ERROR');
    if(diagnostic.stage!=='generation' || !(error instanceof AIError)) diagnostic.failure(error,failure);
    // A secondary write error cannot replace the original failure.
    if(failure.code!=='AI_DATABASE_SCHEMA'){
      try {
        if(dispatched && failure.code==='AI_CONTEXT_CHANGED'){
          await prisma.aIRequestRecord.updateMany({where:{id:requestId,userId,status:'success'},
            data:{status:'superseded',errorCode:failure.code,durationMs:elapsed()}});
        }
        if(!delegated) await skipped(identity,elapsed(),failure.code);
      }catch(writeError){
        diagnostic.stage='record_rejection';
        diagnostic.failure(writeError,internalFailure(writeError,'AI_TRACKING_FAILED'));
      }
    }
    console.info(JSON.stringify({ ...event, status: 'FAILED', durationMs: elapsed(), errorCode: failure.code }));
    throw failure;
  } finally {
    if(dispatched){
      try { await prisma.aILease.deleteMany({where:{owner:requestId}}); }
      catch(error){
        diagnostic.stage='lease_release';
        diagnostic.failure(error,internalFailure(error,'AI_TRACKING_FAILED'));
      }
    }
  }
}
