import { useCallback, useEffect, useState } from 'react'
import StatusCard, { type StatusCardState } from './components/StatusCard'
import { fetchHealth } from './services/health-api'
import type { HealthCheckResponse } from './types/health'
import './App.css'

function App() {
  const [backendState, setBackendState] = useState<StatusCardState>('loading')
  const [healthResponse, setHealthResponse] = useState<HealthCheckResponse | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const checkBackend = useCallback(async () => {
    setBackendState('loading')
    setErrorMessage(null)

    try {
      const response = await fetchHealth()
      setHealthResponse(response)
      setBackendState('online')
    } catch (error) {
      setHealthResponse(null)
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to reach the backend.',
      )
      setBackendState('error')
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    // Cancel a stale request if this effect is cleaned up or restarted.
    void fetchHealth(controller.signal)
      .then((response) => {
        if (controller.signal.aborted) {
          return
        }

        setHealthResponse(response)
        setBackendState('online')
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return
        }

        setHealthResponse(null)
        setErrorMessage(
          error instanceof Error ? error.message : 'Unable to reach the backend.',
        )
        setBackendState('error')
      })

    return () => controller.abort()
  }, [])

  const backendDescription =
    backendState === 'online'
      ? 'The API is responding and ready for requests.'
      : backendState === 'error'
        ? 'The API could not be reached. Check the backend and try again.'
        : 'Checking the API health endpoint…'

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Personal Finance Assistant home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path
                d="M4 17.5 9.2 12l3.5 3.5L20 7.8M14.7 7.8H20v5.3"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.8"
              />
            </svg>
          </span>
          <span>FINANCE ASSISTANT</span>
        </a>
        <span className="environment-badge">
          <span className="environment-dot" />
          LOCAL ENVIRONMENT
        </span>
      </header>

      <section className="dashboard" aria-labelledby="page-title">
        <div className="page-intro">
          <p className="eyebrow">SYSTEM OVERVIEW</p>
          <h1 id="page-title">Your financial workspace</h1>
          <p className="page-description">
            A quick look at the services powering your personal finance assistant.
          </p>
        </div>

        <div className="status-grid" aria-label="Application service status">
          <StatusCard
            title="Frontend"
            state="online"
            description="The React application is running in your browser."
          />
          <StatusCard
            title="Backend API"
            state={backendState}
            description={backendDescription}
          />
        </div>

        <section className="response-panel" aria-labelledby="response-title">
          <div className="response-heading">
            <div>
              <p className="eyebrow">LIVE CONNECTION</p>
              <h2 id="response-title">Health check response</h2>
            </div>
            {backendState === 'online' && (
              <span className="response-method">GET /api/health</span>
            )}
          </div>

          {backendState === 'loading' && (
            <div className="response-state" role="status" aria-live="polite">
              <span className="loading-spinner" aria-hidden="true" />
              <span>Connecting to the backend…</span>
            </div>
          )}

          {backendState === 'online' && healthResponse && (
            <pre className="api-response" aria-live="polite">
              <code>{JSON.stringify(healthResponse, null, 2)}</code>
            </pre>
          )}

          {backendState === 'error' && (
            <div className="error-state" role="alert">
              <div>
                <p className="error-title">Connection failed</p>
                <p className="error-message">{errorMessage}</p>
              </div>
              <button
                className="retry-button"
                type="button"
                onClick={() => void checkBackend()}
              >
                Try again
                <span aria-hidden="true">↻</span>
              </button>
            </div>
          )}
        </section>

        <footer className="dashboard-footer">
          <span>Personal Finance Assistant</span>
          <span>Services are checked when this page loads.</span>
        </footer>
      </section>
    </main>
  )
}

export default App
