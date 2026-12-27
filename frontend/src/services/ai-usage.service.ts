import { z } from 'zod'
import { apiRequest } from './api'
import { SessionExpired } from './auth'

const number = z.number().nonnegative()
const cost = z.string().regex(/^\d+(\.\d+)?$/).nullable()
const tokens = { inputTokens:number.nullable(), outputTokens:number.nullable(), totalTokens:number.nullable() }
const metrics = z.object({
  hits:number.default(0),misses:number.default(0),paid:number.default(0),rateBlocks:number.default(0),tokenBlocks:number.default(0),spendBlocks:number.default(0),inputBlocks:number.default(0),outputBlocks:number.default(0),circuitBlocks:number.default(0),outstanding:number.default(0),hitRate:number.nullish(),
  key:z.string(), requests:number, attempts:number, successes:number, failures:number, insufficient:number,
  rejected:number, pending:number, unknownUsage:number, knownUsage:number, priced:number, converted:number,
  costUsd:cost, costInr:cost, averageMs:number.nullable(), p95Ms:number.nullable(),
  successRate:number.nullable(), attemptSuccessRate:number.nullable(), ...tokens,
})
const outcome = { status:z.string(), durationMs:number.nullable(), costUsd:cost }
const history = z.object({
  total:number, page:number, pageSize:number,
  rows:z.array(z.object({ ...outcome,cacheHit:z.boolean().nullish(), id:z.string(), createdAt:z.string(), feature:z.string(),
    model:z.string().nullable(), stale:z.boolean(), attempts:z.array(z.object({
      ...outcome, ...tokens, number, actualModel:z.string().nullable(),
    })) })),
})
export type Metrics = z.infer<typeof metrics>
export type History = z.infer<typeof history>

export async function loadUsage(params:string, signal:AbortSignal) {
  async function read<T>(name:string,schema:z.ZodType<T>) {
    const response = await apiRequest('/api/ai/usage/'+name+'?'+params,{credentials:'include', cache:'no-store', signal})
    if (response.status===401) throw new SessionExpired()
    if (!response.ok) throw new Error('Usage unavailable')
    return schema.parse((await response.json()).data)
  }
  const [summary,trends,features,models,requests] = await Promise.all([
    read('summary',metrics),read('trends',metrics.array()),read('features',metrics.array()),
    read('models',metrics.array()),read('history',history),
  ])
  return {summary,trends,features,models,requests}
}
