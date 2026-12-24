import { useCallback, useEffect, useRef, useState } from 'react'
import type { HealthCheckResponse } from '../types/health'
import type { StatusCardState } from '../components/StatusCard'

interface HealthStatus {
  state: StatusCardState
  response: HealthCheckResponse | null
  errorMessage: string | null
}

interface UseHealthStatusResult extends HealthStatus {
  retry: () => void
}

type HealthFetcher = (signal?: AbortSignal) => Promise<HealthCheckResponse>

export function useHealthStatus(
  fetchHealth: HealthFetcher,
  serviceName: string,
): UseHealthStatusResult {
  const [health, setHealth] = useState<HealthStatus>({
    state: 'loading',
    response: null,
    errorMessage: null,
  })
  const activeController = useRef<AbortController | null>(null)

  const checkHealth = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const response = await fetchHealth(signal)
        if (!signal?.aborted) {
          setHealth({ state: 'online', response, errorMessage: null })
        }
      } catch (error) {
        if (signal?.aborted) {
          return
        }

        setHealth({
          state: 'error',
          response: null,
          errorMessage:
            error instanceof Error
              ? error.message
              : `Unable to reach the ${serviceName}.`,
        })
      }
    },
    [fetchHealth, serviceName],
  )

  useEffect(() => {
    const controller = new AbortController()
    activeController.current = controller

    const loadInitialHealth = async () => {
      try {
        const response = await fetchHealth(controller.signal)
        if (!controller.signal.aborted) {
          setHealth({ state: 'online', response, errorMessage: null })
        }
      } catch (error) {
        if (controller.signal.aborted) {
          return
        }

        setHealth({
          state: 'error',
          response: null,
          errorMessage:
            error instanceof Error
              ? error.message
              : `Unable to reach the ${serviceName}.`,
        })
      }
    }

    void loadInitialHealth()

    return () => {
      controller.abort()
      if (activeController.current === controller) {
        activeController.current = null
      }
    }
  }, [fetchHealth, serviceName])

  const retry = useCallback(() => {
    activeController.current?.abort()
    const controller = new AbortController()
    activeController.current = controller
    setHealth({ state: 'loading', response: null, errorMessage: null })
    void checkHealth(controller.signal)
  }, [checkHealth])

  return { ...health, retry }
}
