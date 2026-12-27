import type { ErrorRequestHandler } from 'express';

// Only explicitly mapped, public errors may bypass generic 5xx masking.
export class PublicApiError extends Error {
  constructor(readonly statusCode: number, readonly code: string, message: string) {
    super(message);
  }
}

class HttpError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly errors?: Record<string, string[] | undefined>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function createHttpError(
  message: string,
  statusCode: number,
  errors?: Record<string, string[] | undefined>,
): HttpError {
  return new HttpError(message, statusCode, errors);
}

function getErrorStatus(error: unknown): number {
  if (error instanceof HttpError) {
    return error.statusCode;
  }

  if (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 600
  ) {
    return error.status;
  }

  return 500;
}

function diagnostic(error: unknown) {
  if (error instanceof Error) return { name: error.name, message: error.message, stack: error.stack, code: typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : undefined };
  return { name: typeof error, message: String(error) };
}

const errorHandler: ErrorRequestHandler = (error: unknown, request, response, _next) => {
  if (error instanceof PublicApiError) {
    response.status(error.statusCode).json({ status: 'error', code: error.code, message: error.message });
    return;
  }
  const statusCode = getErrorStatus(error);
  const isServerError = statusCode >= 500;

  if (isServerError) {
    console.error('Unexpected server error');
    if (process.env.NODE_ENV !== 'production') {
      const detail = diagnostic(error);
      console.error(JSON.stringify({ ...detail, method: request.method, route: request.originalUrl }));
    }
  }

  response.status(statusCode).json({
    status: 'error',
    message: isServerError
      ? 'Internal server error'
      : error instanceof HttpError
        ? error.message
        : 'Request failed',
    ...(error instanceof HttpError && error.errors ? { errors: error.errors } : {}),
  });
};

export default errorHandler;
