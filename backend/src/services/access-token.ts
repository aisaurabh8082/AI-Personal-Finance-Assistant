import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config/env';

const algorithm = 'HS256';
const claims = {
  ...(config.jwtIssuer && { issuer: config.jwtIssuer }),
  ...(config.jwtAudience && { audience: config.jwtAudience }),
};

export function signAccessToken(userId: string): string {
  return jwt.sign({}, config.jwtSecret, {
    ...claims, algorithm, subject: userId, expiresIn: config.accessTokenSeconds,
  });
}

// verify checks expiration when present. Require exp and a UUID before querying Prisma.
const payloadSchema = z.object({ sub: z.uuid(), exp: z.number().int() });

export function verifyAccessToken(token: string): string | undefined {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { ...claims, algorithms: [algorithm] });
    return payloadSchema.safeParse(payload).data?.sub;
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return undefined;
    throw error;
  }
}
