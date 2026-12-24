import type { CookieOptions } from 'express';
import { config } from './env';

export const cookieName = 'accessToken';
// Host-only on both issuance and removal. Only issuance sets a lifetime.
export const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: config.production,
  sameSite: 'lax',
  path: '/',
};
