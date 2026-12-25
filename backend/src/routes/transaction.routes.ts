import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { getCurrentUser } from '../services/auth.service';
import * as controller from '../controllers/transaction.controller';

const router = Router();
router.use(authenticate, async (req, _res, next) => {
  await getCurrentUser(req.userId!);
  next();
});
router.post('/', controller.create);
router.get('/', controller.list);
router.get('/summary', controller.summary);
router.get('/:id', controller.details);
router.patch('/:id', controller.update);
router.delete('/:id', controller.remove);
export default router;
