import type { ErrorRequestHandler } from 'express';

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

const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
  const statusCode = getErrorStatus(error);
  const isServerError = statusCode >= 500;

  if (isServerError) {
    console.error('Unexpected server error');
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
