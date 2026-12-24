import { Router } from 'express';
import { register } from '../controllers/auth.controller';
import { registrationRateLimiter } from '../middleware/auth-rate-limit';

const authRouter = Router();
authRouter.post('/register', registrationRateLimiter, register);

export default authRouter;
