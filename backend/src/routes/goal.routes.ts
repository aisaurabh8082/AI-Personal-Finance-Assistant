import { goalNotifications } from '../services/goal-notifications';
import { empty } from '../validations/goal.validation';
import { createHttpError } from '../middleware/error-handler';
import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { getCurrentUser } from '../services/auth.service';
import * as controller from '../controllers/goal.controller';

const router = Router();
router.use(authenticate, async (req, _res, next) => {
  await getCurrentUser(req.userId!);
  next();
});
router.get('/', controller.list);
router.get('/notifications', async (req, res) => {
  if (!empty.safeParse(req.query).success) throw createHttpError('Invalid notification query', 400);
  res.json({ status: 'success', data: await goalNotifications(req.userId!) });
});
router.get('/summary', controller.summary);
router.get('/available-savings', controller.available);
router.get('/:id/contributions', controller.history);
router.post('/:id/contributions', controller.postEntry('CONTRIBUTION'));
router.post('/:id/withdrawals', controller.postEntry('WITHDRAWAL'));
router.get('/:id', controller.details);
router.post('/', controller.create);
router.patch('/:id', controller.change('update'));
router.patch('/:id/pause', controller.change('pause'));
router.patch('/:id/resume', controller.change('resume'));
router.delete('/:id', controller.change('archive'));
export default router;
