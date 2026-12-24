import type { Request, Response } from 'express';
import { z } from 'zod';
import { createHttpError } from '../middleware/error-handler';
import { cookieName, cookieOptions } from '../config/auth-cookie';
import { getCurrentUser, loginUser, registerUser } from '../services/auth.service';
import { loginSchema, registrationSchema } from '../validations/auth.validation';
import { config } from '../config/env';

export async function login(request: Request, response: Response): Promise<void> {
  const result = loginSchema.safeParse(request.body);
  if (!result.success) {
    throw createHttpError('Invalid login data', 400, z.flattenError(result.error).fieldErrors);
  }

  const { accessToken, user } = await loginUser(result.data);
  response.cookie(cookieName, accessToken, {
    ...cookieOptions,
    maxAge: config.accessTokenSeconds * 1000,
  });
  response.set('Cache-Control', 'no-store').status(200).json({
    status: 'success',
    message: 'Login successful',
    data: { user },
  });
}

export async function register(request: Request, response: Response): Promise<void> {
  const result = registrationSchema.safeParse(request.body);
  if (!result.success) {
    throw createHttpError('Invalid registration data', 400, z.flattenError(result.error).fieldErrors);
  }

  const user = await registerUser(result.data);
  response.status(201).json({
    status: 'success',
    message: 'User registered successfully',
    data: { user },
  });
}

export async function me(request: Request, response: Response): Promise<void> {
  if (!request.userId) throw createHttpError('Authentication required', 401);
  const user = await getCurrentUser(request.userId);
  response.json({ status: 'success', data: { user } });
}

export function logout(_request: Request, response: Response): void {
  // Clear even stale or malformed cookies. Copied JWTs remain valid until expiry.
  response.clearCookie(cookieName, cookieOptions);
  response.set('Cache-Control', 'no-store').json({ status: 'success', message: 'Logout successful' });
}
