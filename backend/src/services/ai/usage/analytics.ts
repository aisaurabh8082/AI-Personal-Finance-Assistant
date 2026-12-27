import { z } from 'zod';
import { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../../config/prisma';
import { currentDate } from '../../../utils/month';
import { analyticsQuerySchema } from '../../../validations/analytics.validation';
import { addDays } from '../../analytics.service';
import { reportingRange } from '../context/sources';
import { PublicApiError } from '../../../middleware/error-handler';

const filters = z.strictObject({
  period: z.enum(['today','last_7_days','this_month','last_month','last_3_months','this_year','custom']).default('this_month'),
  startDate: z.string().optional(), endDate: z.string().optional(),
  groupBy: z.enum(['day','month']).default('day'),
  feature: z.string().regex(/^[\w.-]{1,64}$/).optional(), model: z.string().regex(/^[\w.:-]{1,150}$/).optional(),
  status: z.enum(['superseded','pending','success','insufficient','rejected','timeout','cancelled','refusal','unknown',
    'incomplete','validation','evidence','provider_failure']).optional(),
  page: z.string().regex(/^[1-9]\d{0,5}$/).transform(Number).default(1),
  pageSize: z.string().regex(/^[1-9]\d?$/).transform(Number).pipe(z.number().max(50)).default(10),
});

function invalid(): never { throw new PublicApiError(400, 'INVALID_USAGE_FILTER', 'Check usage filters and date range.'); }

function scope(userId: string, input: unknown) {
  const f = filters.safeParse(input).data ?? invalid();
  const { period, startDate, endDate, feature, model, status } = f;
  const today = currentDate();
  const recent = period === 'today' || period === 'last_7_days';
  if (recent && (startDate || endDate)) invalid();
  const q = analyticsQuerySchema.safeParse(recent
    ? { period: 'custom', startDate: addDays(today, period === 'today' ? 0 : -6), endDate: today }
    : { period, startDate, endDate }).data ?? invalid();
  const { start, end } = reportingRange(q);
  const midnight = (s: string) => new Date(s + 'T00:00:00+05:30');
  const from = midnight(start), until = midnight(end);
  if (start < '1900-01-01' || +until - +from > 3660 * 86400000) invalid();
  const where = Prisma.sql`r.user_id = ${userId}::uuid AND r.created_at >= ${from.toISOString()}::timestamp AND r.created_at < ${until.toISOString()}::timestamp
    ${feature ? Prisma.sql`AND coalesce(r.template_id,r.feature) = ${feature}` : Prisma.empty}
    ${model ? Prisma.sql`AND r.model = ${model}` : Prisma.empty}
    ${status ? Prisma.sql`AND r.status = ${status}` : Prisma.empty}`;
  return { ...f, start, end, where };
}

export async function report(userId: string, query: unknown, kind: 'summary'|'trends'|'features'|'models'|'history') {
  const { where, page, pageSize, groupBy, start, end } = scope(userId, query);
  if (kind === 'history') {
    const [count, rows] = await prisma.$transaction([
      prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int total FROM ai_requests r WHERE ${where}`,
      prisma.$queryRaw<{ id: string; createdAt: Date; status: string }[]>`
        SELECT r.id,r.cache_hit "cacheHit", r.created_at "createdAt", coalesce(r.template_id,r.feature) feature, r.provider, r.model,
          r.status, r.duration_ms "durationMs", r.error_code "errorCode",
          (SELECT CASE WHEN count(cost_usd)=count(*) THEN sum(cost_usd)::text END
             FROM ai_attempts WHERE request_id=r.id) "costUsd",
          coalesce((SELECT json_agg(json_build_object('number',number,'status',status,'actualModel',actual_model,
            'durationMs',duration_ms,'inputTokens',input_tokens,'outputTokens',output_tokens,'totalTokens',total_tokens,
            'cachedInputTokens',cached_input_tokens,'reasoningTokens',reasoning_tokens,'costUsd',cost_usd::text,
            'costInr',cost_inr::text,'pricingVersion',pricing_version,'errorCode',error_code) ORDER BY number)
            FROM ai_attempts WHERE request_id=r.id),'[]') attempts
        FROM ai_requests r WHERE ${where} ORDER BY r.created_at DESC,r.id DESC LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`
    ], { isolationLevel: 'RepeatableRead' });
    return { total: count[0]!.total, page, pageSize, rows: rows.map(r => ({ ...r,
      stale: r.status === 'pending' && Date.now()-r.createdAt.getTime()>3600000 })) };
  }
  const pattern = groupBy === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM';
  const key = { summary: Prisma.sql`'all'::text`, features: Prisma.sql`coalesce(r.template_id,r.feature)`,
    models: Prisma.sql`r.provider || ' / ' || coalesce(r.model,'unassigned')`,
    trends: Prisma.sql`to_char(r.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata', ${pattern})` }[kind];
  const rows = await prisma.$queryRaw<{ key: string }[]>`
    WITH per_request AS (
      SELECT r.id, ${key} AS bucket, r.status, r.duration_ms,r.cache_hit,r.error_code,
        EXISTS(SELECT 1 FROM ai_reservations b WHERE b.request_id=r.id AND b.state <> 'settled') held,
        count(a.id) calls, count(*) FILTER(WHERE a.status='success') won,
        count(*) FILTER(WHERE a.status <> 'pending') finished,
        count(a.cost_usd) priced, count(a.cost_inr) converted,
        count(*) FILTER(WHERE a.input_tokens IS NOT NULL AND a.output_tokens IS NOT NULL AND a.total_tokens IS NOT NULL) known,
        sum(a.input_tokens) ins, sum(a.cached_input_tokens) cached, sum(a.output_tokens) outs,
        sum(a.total_tokens) tokens, sum(a.cost_usd) usd, sum(a.cost_inr) inr
      FROM ai_requests r LEFT JOIN ai_attempts a ON a.request_id=r.id WHERE ${where} GROUP BY r.id
    ), totals AS (
      SELECT bucket AS key, count(*)::int requests, sum(calls)::int attempts,
        count(*) FILTER(WHERE cache_hit IS TRUE)::int "hits",
        count(*) FILTER(WHERE cache_hit IS FALSE)::int "misses",
        count(*) FILTER(WHERE calls>0)::int "paid",
        count(*) FILTER(WHERE error_code IN ('AI_INSIGHTS_DAY_LIMIT','AI_INSIGHTS_MINUTE_LIMIT','AI_RATE_LIMITED','AI_GENERATION_IN_PROGRESS','AI_INSIGHTS_CAPACITY') AND calls=0)::int "rateBlocks",
        count(*) FILTER(WHERE error_code IN ('AI_TOKEN_LIMIT_EXCEEDED','AI_CONTEXT_TOO_LARGE','AI_PROMPT_TOO_LARGE'))::int "tokenBlocks",
        count(*) FILTER(WHERE error_code IN ('AI_SPENDING_LIMIT_EXCEEDED','AI_PRICING_UNAVAILABLE','AI_USAGE_UNRESOLVED'))::int "spendBlocks",
        count(*) FILTER(WHERE error_code IN ('AI_INPUT_GUARDRAIL_REJECTED','AI_INVALID_CONTEXT','AI_MISSING_CONTEXT'))::int "inputBlocks",
        count(*) FILTER(WHERE error_code IN ('AI_OUTPUT_GUARDRAIL_REJECTED','AI_BUSINESS_RULE','AI_UNKNOWN_EVIDENCE','AI_SCHEMA_INVALID','AI_INVALID_JSON'))::int "outputBlocks",
        count(*) FILTER(WHERE error_code='AI_CIRCUIT_OPEN')::int "circuitBlocks",
        count(*) FILTER(WHERE held)::int "outstanding",
        count(*) FILTER(WHERE status='success')::int successes,
        count(*) FILTER(WHERE status='insufficient')::int insufficient,
        count(*) FILTER(WHERE status='rejected')::int rejected,
        count(*) FILTER(WHERE status='pending')::int pending,
        count(*) FILTER(WHERE status NOT IN ('success','pending','insufficient','rejected'))::int failures,
        count(*) FILTER(WHERE calls>0 AND known=calls)::int "knownUsage",
        count(*) FILTER(WHERE calls>known)::int "unknownUsage",
        (CASE WHEN sum(calls)=0 THEN 0 ELSE sum(ins) END)::float8 "inputTokens", (CASE WHEN sum(calls)=0 THEN 0 ELSE sum(cached) END)::float8 "cachedInputTokens",
        (CASE WHEN sum(calls)=0 THEN 0 ELSE sum(outs) END)::float8 "outputTokens", (CASE WHEN sum(calls)=0 THEN 0 ELSE sum(tokens) END)::float8 "totalTokens",
        (CASE WHEN sum(calls)=0 THEN 0 ELSE sum(usd) END)::text "costUsd", sum(inr)::text "costInr", sum(priced)::int priced, sum(converted)::int converted,
        avg(duration_ms)::float8 "averageMs", percentile_disc(0.95) within group(order by duration_ms) "p95Ms",
        sum(won)::float8/nullif(sum(finished),0)::float8 "attemptSuccessRate",
        sum(priced)::float8/nullif(sum(calls),0)::float8 "costCoverage"
      FROM per_request GROUP BY bucket
    ) SELECT *,hits::float8/nullif(hits+misses,0) "hitRate", successes::float8/nullif(successes+failures,0) "successRate" FROM totals ORDER BY key`;
  const empty = { hitRate:null,hits:0,misses:0,paid:0,rateBlocks:0,tokenBlocks:0,spendBlocks:0,inputBlocks:0,outputBlocks:0,circuitBlocks:0,outstanding:0, requests: 0, attempts: 0, successes: 0, failures: 0, insufficient: 0, rejected: 0, pending: 0,
    knownUsage: 0, unknownUsage: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, totalTokens: 0,
    costUsd: '0', costInr: null, priced: 0, converted: 0, averageMs: null, p95Ms: null,
    attemptSuccessRate: null, costCoverage: null, successRate: null };
  if (kind === 'summary') return rows[0] ?? { key: 'all', ...empty };
  if (kind !== 'trends') return rows;
  const lookup = new Map(rows.map(row => [row.key,row]));
  const keys = new Set<string>();
  for (let day=start; day<end; day=addDays(day,1)) keys.add(day.slice(0, groupBy === 'day' ? 10 : 7));
  return [...keys].map(key => lookup.get(key) ?? { key, ...empty });
}

