import { Link, Navigate, Outlet } from 'react-router'
import { NotificationProvider } from './NotificationProvider'
import { useAuth } from '../hooks/useAuth'

export function SessionGate() {
  const { session, verifySession } = useAuth()
  if (session.status === 'loading') return <main className="session-state" role="status">Checking your session…</main>
  if (session.status === 'unavailable') return <main className="session-state">
    <h1>Unable to check your session</h1>
    <p role="alert">{session.message}</p>
    <button onClick={verifySession}>Try again</button>
    <Link to="/system-status">Check system status</Link>
  </main>
  return <Outlet />
}

export function ProtectedRoute() {
  const { session } = useAuth()
  return session.status === 'authenticated' ? <NotificationProvider key={session.user.id}><Outlet /></NotificationProvider> : <Navigate to="/login" replace />
}

export function GuestRoute() {
  const { session } = useAuth()
  return session.status === 'guest' ? <Outlet /> : <Navigate to="/dashboard" replace />
}
