import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate';
import { createHttpError } from '../middleware/error-handler';
import { getCurrentUser } from '../services/auth.service';
import { patch, read, save } from '../services/notification.service';

const router = Router();
router.use(authenticate, async (req, _res, next) => {
  await getCurrentUser(req.userId!);
  if (Object.keys(req.query).length) throw createHttpError('Unexpected query parameters', 400);
  next();
});
router.get('/', async (req, res) => {
  res.json({ status: 'success', data: { preferences: await read(req.userId!) } });
});
router.patch('/', async (req, res) => {
  const result = patch.safeParse(req.body);
  if (!result.success) {
    const { fieldErrors, formErrors } = z.flattenError(result.error);
    throw createHttpError('Invalid notification preferences', 400, { ...fieldErrors, request: formErrors });
  }
  res.json({ status: 'success', data: { preferences: await save(req.userId!, result.data) } });
});
export default router;
