import type { HealthCheckResponse } from '../types/health'
import type { StatusCardState } from './StatusCard'

interface HealthResponsePanelProps {
  title: string
  endpoint: string
  serviceName: string
  state: StatusCardState
  response: HealthCheckResponse | null
  errorMessage: string | null
  onRetry: () => void
}

function HealthResponsePanel({
  title,
  endpoint,
  serviceName,
  state,
  response,
  errorMessage,
  onRetry,
}: HealthResponsePanelProps) {
  return (
    <section className="response-panel" aria-label={title}>
      <div className="response-heading">
        <div>
          <p className="eyebrow">LIVE CONNECTION</p>
          <h2>{title}</h2>
        </div>
        {state === 'online' && <span className="response-method">GET {endpoint}</span>}
      </div>

      {state === 'loading' && (
        <div className="response-state" role="status" aria-live="polite">
          <span className="loading-spinner" aria-hidden="true" />
          <span>Connecting to {serviceName}…</span>
        </div>
      )}

      {state === 'online' && response && (
        <pre className="api-response" aria-live="polite">
          <code>{JSON.stringify(response, null, 2)}</code>
        </pre>
      )}

      {state === 'error' && (
        <div className="error-state" role="alert">
          <div>
            <p className="error-title">Connection failed</p>
            <p className="error-message">{errorMessage}</p>
          </div>
          <button className="retry-button" type="button" onClick={onRetry}>
            Try again
            <span aria-hidden="true">↻</span>
          </button>
        </div>
      )}
    </section>
  )
}

export default HealthResponsePanel
