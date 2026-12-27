import { allowance } from '../services/ai/controls/budget';
import { change, patchSchema } from '../services/ai/controls/settings';
import usageRouter from './usage.routes';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config/env';
import { authenticate } from '../middleware/authenticate';
import { PublicApiError } from '../middleware/error-handler';
import { buildFinancialContext } from '../services/ai/context/financial-context';
import { ContextError } from '../services/ai/context/schema';
import { AIError } from '../services/ai/errors';
import { buildFinancialPrompt } from '../services/ai/prompts/financial-prompt';
import { listTemplates } from '../services/ai/prompts/registry';
import { templateIdSchema } from '../services/ai/prompts/types';
import { listSchemas } from '../services/ai/structured/registry';
import { validateCandidate } from '../services/ai/structured/service';
import { analyticsQuerySchema } from '../validations/analytics.validation';
import { testConnection } from '../services/openai-connection.service';
import insightsRouter from './insights.routes';

const router = Router();
router.use(['/settings','/limits','/cache'],(_req,res,next)=>{res.set('Cache-Control','no-store');next();},authenticate);
router.get('/settings',async(req,res)=>{res.json({status:'success',data:await change(req.userId!)});});
router.patch('/settings',async(req,res)=>{
  const patch=patchSchema.safeParse(req.body);
  if(!patch.success || Object.keys(req.query).length) throw new PublicApiError(400,'AI_SETTINGS_INVALID','Check personal limits.');
  res.json({status:'success',data:await change(req.userId!,patch.data)});
});
router.get('/limits/status',async(req,res)=>{res.json({status:'success',data:await allowance(req.userId!)});});
router.delete('/cache',async(req,res)=>{
  if(Object.keys(req.query).length || Object.keys(req.body??{}).length) throw new PublicApiError(400,'AI_SETTINGS_INVALID','No parameters expected.');
  await change(req.userId!,undefined,true);
  res.json({status:'success',data:{cleared:true}});
});
router.use('/usage', (_req,res,next) => { res.set('Cache-Control','no-store'); next(); }, authenticate, usageRouter);
router.use('/insights', authenticate, insightsRouter);
const limit = rateLimit({
  windowMs: 60_000, limit: 3,
  keyGenerator: req => req.userId!,
  standardHeaders: 'draft-8', legacyHeaders: false,
  message: { status: 'error', code: 'AI_TEST_LIMIT', message: 'Try again in one minute.' },
});

router.get('/status', authenticate, (_req, res) => {
  res.json({ status: 'success', data: {
    enabled: config.openai.enabled, configured: Boolean(config.openai.settings),
  } });
});

const empty = z.strictObject({});
const previewLimit = rateLimit({
  windowMs: 60_000, limit: 10, keyGenerator: req => req.userId!,
  standardHeaders: 'draft-8', legacyHeaders: false,
  message: { status: 'error', code: 'CONTEXT_LIMIT', message: 'Try again in one minute.' },
});

router.use(['/prompts', '/schemas', '/structured'], authenticate, (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (process.env.NODE_ENV !== 'development')
    throw new PublicApiError(403, 'AI_DEV_ONLY', 'Development only.');
  next();
}, rateLimit({
  windowMs: 60_000, limit: 10, keyGenerator: req => (req.baseUrl.endsWith('/prompts') ? 'prompts:' : 'schemas:') + req.userId!,
  standardHeaders: 'draft-8', legacyHeaders: false,
  message: { status: 'error', code: 'AI_PROMPT_LIMIT', message: 'Try again in one minute.' },
}));

router.get('/schemas', (_req, res) => {
  res.json({ status: 'success', data: { schemas: listSchemas() } });
});

const validationBody = z.strictObject({
  template: templateIdSchema, analytics: analyticsQuerySchema, candidate: z.object({}).catchall(z.unknown()),
});
router.post('/structured/validate', async (req, res) => {
  const parsed = validationBody.safeParse(req.body);
  if (!parsed.success || !empty.safeParse(req.query).success)
    throw new PublicApiError(400, 'AI_INVALID_REQUEST', 'Invalid candidate, template or reporting period.');
  const { template, analytics, candidate } = parsed.data;
  try {
    const context = await buildFinancialContext(req.userId!, analytics);
    const data = validateCandidate({ templateId: template, context }, candidate);
    res.json({ status: 'success', data });
  } catch (error) {
    if (error instanceof AIError) throw new PublicApiError(422, error.code, error.message);
    throw new PublicApiError(503, 'CONTEXT_UNAVAILABLE', 'Financial context unavailable.');
  }
});

router.get('/prompts', (req, res) => {
  if (!empty.safeParse(req.query).success)
    throw new PublicApiError(400, 'AI_INVALID_PROMPT_OPTIONS', 'No parameters expected.');
  res.json({ status: 'success', data: { templates: listTemplates() } });
});

router.get('/prompts/preview', async (req, res) => {
  const { template, ...period } = req.query;
  const id = templateIdSchema.safeParse(template);
  if (!id.success) throw new PublicApiError(400, 'AI_UNSUPPORTED_TEMPLATE', 'Unsupported financial prompt template.');
  const query = analyticsQuerySchema.safeParse(period);
  if (!query.success) throw new PublicApiError(400, 'CONTEXT_INVALID_REQUEST', 'Invalid reporting period or parameters.');
  try {
    const context = await buildFinancialContext(req.userId!, query.data);
    const {instructions,...preview}=buildFinancialPrompt(id.data, context);
    res.json({ status: 'success', data: preview });
  } catch (error) {
    if (error instanceof ContextError)
      throw new PublicApiError(503, error.code, 'Financial context unavailable.');
    if (error instanceof AIError)
      throw new PublicApiError(error.code === 'AI_MISSING_CONTEXT' ? 422 : 503, error.code, error.message);
    throw new PublicApiError(503, 'AI_PROMPT_FAILED', 'Could not build the financial prompt.');
  }
});

router.get('/context/preview', authenticate, (req, res, next) => {
  if (process.env.NODE_ENV !== 'development')
    throw new PublicApiError(403, 'AI_DEV_ONLY', 'Development only.');
  next();
}, previewLimit, async (req, res) => {
  const query = analyticsQuerySchema.safeParse(req.query);
  if (!query.success) throw new PublicApiError(400, 'CONTEXT_INVALID_REQUEST', 'Invalid reporting period.');
  try {
    const data = await buildFinancialContext(req.userId!, query.data);
    res.set('Cache-Control', 'no-store').json({ status: 'success', data });
  } catch (error) {
    const code = error instanceof ContextError ? error.code : 'CONTEXT_UNAVAILABLE';
    throw new PublicApiError(code === 'CONTEXT_INVALID_REQUEST' ? 400 : 503, code, 'Financial context unavailable.');
  }
});

router.post('/test-connection', authenticate, (req, res, next) => {
  if (process.env.NODE_ENV !== 'development') {
    res.status(403).json({ status: 'error', code: 'AI_DEV_ONLY', message: 'Development only.' });
    return;
  }
  if (!empty.safeParse(req.body).success || !empty.safeParse(req.query).success) {
    res.status(400).json({ status: 'error', code: 'AI_INVALID_INPUT', message: 'Send only an empty JSON object.' });
    return;
  }
  next();
}, limit, async (_req, res) => {
  const data = await testConnection(_req.userId!);
  res.json({ status: 'success', data });
});

export default router;
