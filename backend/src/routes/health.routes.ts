import { Router } from 'express';
import { getDatabaseHealth } from '../controllers/database-health.controller';

const healthRouter = Router();

healthRouter.get('/health', (_request, response) => {
  response.status(200).json({
    status: 'ok',
    message: 'API is healthy',
    timestamp: new Date().toISOString(),
  });
});

healthRouter.get('/health/database', getDatabaseHealth);

export default healthRouter;
