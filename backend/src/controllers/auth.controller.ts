import type { Request, Response } from 'express';
import { z } from 'zod';
import { createHttpError } from '../middleware/error-handler';
import { registerUser } from '../services/auth.service';
import { registrationSchema } from '../validations/auth.validation';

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
