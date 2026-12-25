import goalRouter from './routes/goal.routes';
import notificationRouter from './routes/notification.routes';
import budgetRouter from './routes/budget.routes';
import transactionRouter from './routes/transaction.routes';
import categoryRouter from './routes/category.routes';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import express from 'express';
import { config } from './config/env';
import { protectWrites } from './middleware/csrf';
import authRouter from './routes/auth.routes';
import dashboardRouter from './routes/dashboard.routes';
import errorHandler, { createHttpError } from './middleware/error-handler';
import healthRouter from './routes/health.routes';
import analyticsRouter from './routes/analytics.routes';
import advancedAnalyticsRouter from './routes/advanced-analytics.routes';
import budgetGoalAnalyticsRouter from './routes/budget-goal-analytics.routes';
import reportRouter from './routes/report.routes';
import dashboardAnalyticsRouter from './routes/dashboard-analytics.routes';

const app = express();

app.use(cors({ origin: [config.frontendOrigin], credentials: true }));
app.use('/api', protectWrites);
app.use(cookieParser());
app.use(express.json());
app.use('/api', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/settings/notifications', notificationRouter);
app.use('/api/goals', goalRouter);
app.use('/api/budgets', budgetRouter);
app.use('/api/transactions', transactionRouter);
app.use('/api/categories', categoryRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/analytics/advanced', advancedAnalyticsRouter);
app.use('/api/analytics', budgetGoalAnalyticsRouter);
app.use('/api/reports', reportRouter);
app.use('/api/dashboard', dashboardAnalyticsRouter);

app.use((_request, _response, next) => {
  next(createHttpError('Route not found', 404));
});

// Keep error handling last so it receives errors forwarded by earlier middleware.
app.use(errorHandler);

export default app;
