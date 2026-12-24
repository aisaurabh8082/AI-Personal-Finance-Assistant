import { Router } from 'express';
import { dashboard } from '../controllers/dashboard.controller';
import { authenticate } from '../middleware/authenticate';

const dashboardRouter = Router();
dashboardRouter.get('/', authenticate, dashboard);

export default dashboardRouter;
