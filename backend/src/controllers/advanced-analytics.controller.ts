import type { Request, Response } from 'express';
import { analyticsQuerySchema } from '../validations/analytics.validation';
import { createHttpError } from '../middleware/error-handler';
import { getAdvancedAnalytics } from '../services/advanced-analytics.service';
export async function advancedAnalytics(request:Request,response:Response){if(!request.userId)throw createHttpError('Authentication required',401);const parsed=analyticsQuerySchema.safeParse(request.query);if(!parsed.success)throw createHttpError('Invalid analytics query',400);response.setHeader('Cache-Control','private, no-store');response.json({status:'success',data:await getAdvancedAnalytics(request.userId,parsed.data)});}
