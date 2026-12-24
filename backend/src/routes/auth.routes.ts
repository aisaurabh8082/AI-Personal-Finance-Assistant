import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { login, logout, me, register } from '../controllers/auth.controller';
import { loginRateLimiter, registrationRateLimiter } from '../middleware/auth-rate-limit';

const authRouter = Router();
authRouter.get('/me', authenticate, me);
authRouter.post('/logout', logout);
authRouter.post('/login', loginRateLimiter, login);
authRouter.post('/register', registrationRateLimiter, register);

export default authRouter;
