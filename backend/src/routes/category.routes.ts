import { getCurrentUser } from '../services/auth.service';
import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import * as controller from '../controllers/category.controller';

const router = Router();
router.use(authenticate, async (req, _res, next) => {
  await getCurrentUser(req.userId!);
  next();
});
router.get('/', controller.list);
router.post('/', controller.create);
router.patch('/:id', controller.update);
router.patch('/:id/archive', controller.archive(true));
router.patch('/:id/restore', controller.archive(false));
export default router;
