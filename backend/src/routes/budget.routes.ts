import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { getCurrentUser } from '../services/auth.service';
import * as controller from '../controllers/budget.controller';

const router = Router();
router.use(authenticate, async (req, _res, next) => {
  await getCurrentUser(req.userId!);
  next();
});
router.get('/', controller.overview);
for (const kind of ['monthly', 'categories'] as const) {
  router.post('/' + kind, controller.create(kind));
  router.patch('/' + kind + '/:id', controller.update(kind));
  router.delete('/' + kind + '/:id', controller.remove(kind));
}
export default router;
