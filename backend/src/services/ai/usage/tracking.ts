import { usageRepository } from './repository';
import type { AIErrorCode } from '../errors';
import type { AIUsage } from '../types';
import { combinedCost, effectivePrice, estimate } from './pricing';

export interface Receipt {
  usage?: AIUsage;
  actualModel?: string;
  responseId?: string;
  unsupported: boolean;
}

type Identity = { cacheHit?:boolean; id: string; userId: string; feature: string; provider: string; model?: string;
  templateId?: string; templateVersion?: string; schemaVersion?: string };

function status(code?: AIErrorCode) {
  if (!code) return 'success';
  return ({
    AI_TIMEOUT: 'timeout', AI_CANCELLED: 'cancelled', AI_REFUSAL: 'refusal',
    AI_NETWORK_ERROR: 'unknown', AI_INCOMPLETE_RESPONSE: 'incomplete', AI_OUTPUT_LIMIT: 'incomplete',
    AI_OUTPUT_GUARDRAIL_REJECTED:'validation', AI_EMPTY_RESPONSE: 'incomplete', AI_INVALID_JSON: 'validation', AI_SCHEMA_INVALID: 'validation',
    AI_UNKNOWN_EVIDENCE: 'evidence', AI_BUSINESS_RULE: 'evidence',
  } as Partial<Record<AIErrorCode, string>>)[code] ?? 'provider_failure';
}

export async function skipped(identity: Identity, durationMs: number, errorCode?: AIErrorCode) {
  await usageRepository.begin({ ...identity, durationMs, errorCode: errorCode ?? null,
    status: errorCode ? 'rejected' : 'insufficient', completedAt: new Date() });
}

export class Tracker {
  private costs: (string | undefined)[] = [];
  private attempt: undefined | { id: string; createdAt: Date };
  private receipt: undefined | Receipt;
  private started = 0;
  constructor(private identity: Identity, private preReserved=false) {}

  async begin() {
    await usageRepository.begin(this.identity);
  }

  async start(number: number,plan:import('../controls/budget').Plan,reservationHeld=false) {
    this.receipt = undefined;
    this.attempt = reservationHeld
      ? await usageRepository.startReserved(this.identity.id, this.identity.provider, number)
      : await usageRepository.start(this.identity.id, this.identity.provider, number,plan);
    this.preReserved=false;
    this.started = performance.now();
  }

  capture = (receipt: Receipt) => { this.receipt = receipt; };

  async finish(durationMs: number, errorCode?: AIErrorCode, retry = false,retryAfter?:number) {
    const { id, provider, model } = this.identity;
    const completedAt = new Date();
    const state = status(errorCode);
    const request = { durationMs, errorCode: errorCode ?? null, completedAt,
      status: !this.attempt && !this.costs.length ? 'rejected' : state };
    if (!this.attempt) {
      if(this.preReserved) {
        await usageRepository.finishUnattempted(id,request);
        this.preReserved=false;
      } else {
        await usageRepository.finish(id, request);
      }
      return null;
    }
    const { actualModel, responseId, usage, unsupported } = this.receipt ?? {};
    const elapsed = Math.round(performance.now() - this.started);
    const p = usage && !unsupported ? await effectivePrice(provider, actualModel ?? model!, this.attempt.createdAt) : null;
    const cost = estimate(p, usage);
    await usageRepository.finish(id, request, { id: this.attempt.id, retry,retryAfter,
      data: { status: state, errorCode: errorCode ?? null, durationMs: elapsed, completedAt, responseId: responseId ?? null, actualModel: actualModel ?? null,
        ...usage, ...cost, pricingVersion: p?.version ?? null, snapshot: p ? JSON.parse(JSON.stringify(p)) : undefined } });
    this.attempt = undefined;
    this.costs.push(cost?.costUsd);
    return combinedCost(this.costs);
  }

  async finishAttempt(durationMs: number) {
    if (!this.attempt) return;
    const { provider, model } = this.identity;
    const { actualModel, responseId, usage, unsupported } = this.receipt ?? {};
    const elapsed = Math.round(performance.now() - this.started);
    const p = usage && !unsupported ? await effectivePrice(provider, actualModel ?? model!, this.attempt.createdAt) : null;
    const cost = estimate(p, usage);
    await usageRepository.finishAttempt(this.attempt.id, {
      status:'success', completedAt:new Date(), durationMs:elapsed,
      responseId:responseId ?? null, actualModel:actualModel ?? null, ...usage, ...cost,
      pricingVersion:p?.version ?? null, snapshot:p ? JSON.parse(JSON.stringify(p)) : undefined,
    });
    this.attempt = undefined;
    this.costs.push(cost?.costUsd);
  }
}

