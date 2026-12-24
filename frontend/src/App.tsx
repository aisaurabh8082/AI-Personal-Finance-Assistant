import HealthResponsePanel from './components/HealthResponsePanel'
import StatusCard from './components/StatusCard'
import { useHealthStatus } from './hooks/useHealthStatus'
import { fetchDatabaseHealth, fetchHealth } from './services/health-api'
import './App.css'

function App() {
  const backend = useHealthStatus(fetchHealth, 'the backend API')
  const database = useHealthStatus(fetchDatabaseHealth, 'the PostgreSQL database')

  const backendDescription =
    backend.state === 'online'
      ? 'The API is responding and ready for requests.'
      : backend.state === 'error'
        ? 'The API could not be reached. Check the backend and try again.'
        : 'Checking the API health endpoint…'

  const databaseDescription =
    database.state === 'online'
      ? 'The PostgreSQL database is accepting connections.'
      : database.state === 'error'
        ? 'The database could not be reached. Check the database connection.'
        : 'Checking the database health endpoint…'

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
            state={backend.state}
            description={backendDescription}
          />
          <StatusCard
            title="PostgreSQL Database"
            state={database.state}
            description={databaseDescription}
          />
        </div>

        <div className="response-list">
          <HealthResponsePanel
            title="Backend API health check"
            endpoint="/api/health"
            serviceName="the backend"
            state={backend.state}
            response={backend.response}
            errorMessage={backend.errorMessage}
            onRetry={backend.retry}
          />
          <HealthResponsePanel
            title="PostgreSQL database health check"
            endpoint="/api/health/database"
            serviceName="the database"
            state={database.state}
            response={database.response}
            errorMessage={database.errorMessage}
            onRetry={database.retry}
          />
        </div>

        <footer className="dashboard-footer">
          <span>Personal Finance Assistant</span>
          <span>Services are checked when this page loads.</span>
        </footer>
      </section>
    </main>
  )
}

export default App
