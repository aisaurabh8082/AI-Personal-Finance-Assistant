import type { Request, Response } from 'express';
import { verifyDatabaseConnection } from '../services/database-health.service';

export async function getDatabaseHealth(
  _request: Request,
  response: Response,
): Promise<void> {
  try {
    await verifyDatabaseConnection();

    response.status(200).json({
      status: 'ok',
      message: 'Database is connected',
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Keep connection details and driver errors out of the public health response.
    console.error('Database health check failed.');
    response.status(503).json({
      status: 'error',
      message: 'Database is unavailable',
      timestamp: new Date().toISOString(),
    });
  }
}
