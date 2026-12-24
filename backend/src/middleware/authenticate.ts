import type { RequestHandler } from 'express';
import { cookieName } from '../config/auth-cookie';
import { verifyAccessToken } from '../services/access-token';
import { createHttpError } from './error-handler';

export const authenticate: RequestHandler = (request, response, next) => {
  response.set('Cache-Control', 'no-store');
  const token: unknown = request.cookies?.[cookieName];
  const userId = typeof token === 'string' && verifyAccessToken(token);
  if (!userId) throw createHttpError('Authentication required', 401);

  request.userId = userId;
  next();
};
