import {internalFailure} from '../services/ai/diagnostics';
import { Router } from 'express';
import { PublicApiError } from '../middleware/error-handler';
import { type AIErrorCode } from '../services/ai/errors';
import { insightOptions, insightStatus } from '../services/ai/insights/request';
import { generateFinancialInsights } from '../services/ai/insights/service';

const router = Router();

const statusCodes: Partial<Record<AIErrorCode, number>> = {
  AI_INSIGHTS_MINUTE_LIMIT:429,AI_INSIGHTS_DAY_LIMIT:429,AI_GENERATION_IN_PROGRESS:429,
  AI_TOKEN_LIMIT_EXCEEDED:429,AI_SPENDING_LIMIT_EXCEEDED:429,AI_PRICING_UNAVAILABLE:503,
  AI_USAGE_UNRESOLVED:409,AI_CONTEXT_CHANGED:409,AI_INPUT_GUARDRAIL_REJECTED:422,
  AI_OUTPUT_GUARDRAIL_REJECTED:422,AI_CONTEXT_TOO_LARGE:422,AI_CIRCUIT_OPEN:503,AI_PROVIDER_UNAVAILABLE:503,
  AI_DATABASE_SCHEMA:503, AI_INTERNAL_ERROR:500, AI_SCHEMA_CONFIGURATION:503, AI_ACCESS_DENIED:502,
  AI_TRACKING_FAILED: 503, AI_INSIGHTS_INVALID_REQUEST: 400, AI_DISABLED: 503, AI_NOT_CONFIGURED: 503,
  AI_UNSUPPORTED_STRUCTURED_MODEL: 503, AI_STRUCTURED_NOT_CONFIGURED: 503,
  AI_INSIGHTS_BUSY: 429, AI_INSIGHTS_CAPACITY: 429, AI_RATE_LIMITED: 429,
  AI_INSUFFICIENT_QUOTA: 503, AI_TIMEOUT: 504, AI_CANCELLED: 408,
  AI_CONTEXT_FAILED: 503, AI_PROMPT_FAILED: 503, AI_PROMPT_TOO_LARGE: 503,
  AI_REFUSAL: 422,
};

router.get('/status', (_req, res) => {
  res.json({ status: 'success', data: insightStatus() });
});
router.get('/options', (_req, res) => {
  res.json({ status: 'success', data: insightOptions() });
});
router.post('/generate',
  async (req, res) => {
    if (Object.keys(req.query).length)
      throw new PublicApiError(400, 'AI_INSIGHTS_INVALID_REQUEST', 'Send only a JSON request body.');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once('close', cancel);
    try {
      const data = await generateFinancialInsights(req.userId!, req.body, { signal: controller.signal });
      if (!res.destroyed) res.json({ status: 'success', data });
    } catch (error) {
      if (res.destroyed) return;
      const failure = internalFailure(error);
      const status = statusCodes[failure.code] ?? 502;
      if(failure.retryAfter) res.set('Retry-After',String(failure.retryAfter));
      throw new PublicApiError(status, failure.code, failure.message);
    } finally {
      res.off('close', cancel);
    }
  });

export default router;
