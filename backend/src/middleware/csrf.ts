import type { RequestHandler } from 'express';
import { config } from '../config/env';
import { createHttpError } from './error-handler';

export const protectWrites: RequestHandler = (request, _response, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return next();

  // Fail closed even before login. HTML forms cannot submit application/json.
  if (request.get('Origin') !== config.frontendOrigin) {
    throw createHttpError('Untrusted request origin', 403);
  }
  if (!request.is('application/json')) {
    throw createHttpError('Expected application/json', 415);
  }
  next();
};
