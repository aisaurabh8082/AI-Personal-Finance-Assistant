import { rateLimit } from 'express-rate-limit';
import { createHttpError } from './error-handler';

export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_request, _response, next) => {
    next(createHttpError('Too many login attempts. Please try again later.', 429));
  },
});

export const registrationRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_request, _response, next) => {
    next(createHttpError('Too many registration attempts. Please try again later.', 429));
  },
});
