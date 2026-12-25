import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { analytics, analyticsPart } from '../controllers/analytics.controller';
const router=Router(); router.get('/',authenticate,analytics); for (const path of ['/summary','/cash-flow','/savings','/categories','/comparison']) router.get(path,authenticate,analyticsPart); export default router;
