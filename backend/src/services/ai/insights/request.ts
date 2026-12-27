import { z } from 'zod';
import { config } from '../../../config/env';
import { currentDate } from '../../../utils/month';
import { analyticsQuerySchema } from '../../../validations/analytics.validation';
import { supportsStructured } from '../openai-provider';
import { templateIdSchema } from '../prompts/types';
import { AIError } from '../errors';

const defaultTemplate = 'COMPREHENSIVE_INSIGHTS';
const maxDays = 366;
const requestSchema = analyticsQuerySchema.safeExtend({
  template: templateIdSchema.default(defaultTemplate),
  forceRefresh: z.boolean().default(false),
  groupBy: z.never().optional(),
}).refine(({ startDate, endDate }) => !startDate || !endDate ||
  (startDate >= '0002-01-01' && Date.parse(endDate) - Date.parse(startDate) < maxDays * 86400000));

export function parseRequest(input: unknown) {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) throw new AIError('AI_INSIGHTS_INVALID_REQUEST');
  const { template, forceRefresh, groupBy, ...analytics } = parsed.data;
  return { template, forceRefresh, analytics };
}

export function insightOptions() {
  return {
    templates: templateIdSchema.options,
    periods: analyticsQuerySchema.shape.period.unwrap().options,
    defaultTemplate, defaultPeriod: analyticsQuerySchema.parse({}).period,
    custom: { format: 'YYYY-MM-DD', timezone: 'Asia/Kolkata', minDate: '0002-01-01',
      maxDate: currentDate(), inclusive: true, maxDays },
  };
}

export function insightStatus() {
  const { enabled, settings, structuredLimit } = config.openai;
  const reason = !enabled ? 'AI_DISABLED'
    : !settings ? 'AI_NOT_CONFIGURED'
    : !supportsStructured(settings.OPENAI_MODEL) ? 'AI_UNSUPPORTED_STRUCTURED_MODEL'
    : !structuredLimit ? 'AI_STRUCTURED_NOT_CONFIGURED' : null;
  return { enabled, configured: Boolean(settings), available: reason === null, reason, connectivityVerified: false } as const;
}
