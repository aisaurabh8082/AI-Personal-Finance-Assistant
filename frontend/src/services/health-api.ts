import type { HealthCheckResponse } from '../types/health'

import { apiRequest } from './api'

function isHealthCheckResponse(value: unknown): value is HealthCheckResponse {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  return (
    'status' in value &&
    value.status === 'ok' &&
    'message' in value &&
    typeof value.message === 'string' &&
    'timestamp' in value &&
    typeof value.timestamp === 'string'
  )
}

async function fetchHealthEndpoint(
  endpoint: string,
  serviceName: string,
  signal?: AbortSignal,
): Promise<HealthCheckResponse> {
  const response = await apiRequest(endpoint, {
    headers: { Accept: 'application/json' },
    signal,
  })

  if (!response.ok) {
    throw new Error(`${serviceName} health check failed with HTTP ${response.status}.`)
  }

  const payload: unknown = await response.json()
  if (!isHealthCheckResponse(payload)) {
    throw new Error(`${serviceName} returned an unexpected health check response.`)
  }

  return payload
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthCheckResponse> {
  return fetchHealthEndpoint('/api/health', 'Backend API', signal)
}

export function fetchDatabaseHealth(signal?: AbortSignal): Promise<HealthCheckResponse> {
  return fetchHealthEndpoint('/api/health/database', 'Database', signal)
}
