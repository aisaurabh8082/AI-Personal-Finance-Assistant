import type { Request, Response } from 'express';
import { z } from 'zod';
import { createHttpError } from '../middleware/error-handler';
import { analyticsQuerySchema } from '../validations/analytics.validation';
import { getAnalytics } from '../services/analytics.service';

export async function analytics(request: Request, response: Response) {
  if (!request.userId) throw createHttpError('Authentication required', 401);
  const parsed = analyticsQuerySchema.safeParse(request.query);
  if (!parsed.success) { const { fieldErrors, formErrors } = z.flattenError(parsed.error); throw createHttpError('Invalid analytics query', 400, { ...fieldErrors, ...(formErrors.length ? { query: formErrors } : {}) }); }
  response.setHeader('Cache-Control', 'private, no-store'); response.json({ status: 'success', data: await getAnalytics(request.userId, parsed.data) });
}
export async function analyticsPart(request: Request, response: Response) {
  if (!request.userId) throw createHttpError('Authentication required', 401);
  const parsed = analyticsQuerySchema.safeParse(request.query); if (!parsed.success) throw createHttpError('Invalid analytics query', 400);
  response.setHeader('Cache-Control', 'private, no-store'); response.json({ status: 'success', data: await getAnalytics(request.userId, parsed.data) });
}
