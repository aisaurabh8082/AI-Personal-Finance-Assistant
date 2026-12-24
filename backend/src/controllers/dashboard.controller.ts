import type { Request, Response } from 'express';
import { z } from 'zod';
import { createHttpError } from '../middleware/error-handler';
import { getDashboard } from '../services/dashboard.service';
import { dashboardQuerySchema } from '../validations/dashboard.validation';

export async function dashboard(request: Request, response: Response) {
  if (!request.userId) throw createHttpError('Authentication required', 401);
  const result = dashboardQuerySchema().safeParse(request.query);
  if (!result.success) {
    const { formErrors, fieldErrors } = z.flattenError(result.error);
    throw createHttpError('Invalid dashboard query', 400, {
      ...fieldErrors, ...(formErrors.length && { query: ['Only month is supported'] }),
    });
  }
  const data = await getDashboard(request.userId, result.data.month);
  response.json({ status: 'success', data });
}
