import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import SystemStatus from './App.tsx'
import { AuthProvider } from './components/AuthProvider'
import { SessionGate, GuestRoute, ProtectedRoute } from './components/AuthRoutes'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Settings from './pages/Settings'
import Budgets from './pages/Budgets'
import Goals from './pages/Goals'
import Transactions from './pages/Transactions'
import Register from './pages/Register'
import Analytics from './pages/Analytics'
import AIInsights from './pages/AIInsights'

const AISettings = lazy(() => import('./pages/AISettings'))
const AIUsage = lazy(() => import('./pages/AIUsage'))
const AIChat = lazy(() => import('./pages/AIChat'))

export function AppRoutes() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/system-status" element={<SystemStatus />} />
        <Route element={<SessionGate />}>
          <Route element={<GuestRoute />}>
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
          </Route>
          <Route element={<ProtectedRoute />}>
            <Route path="/goals" element={<Goals />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/budgets" element={<Budgets />} />
            <Route path="/transactions" element={<Transactions />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/ai-settings" element={<Suspense fallback={<div role="status">Loading preferences…</div>}><AISettings /></Suspense>} />
            <Route path="/ai-usage" element={<Suspense fallback={<div role="status">Loading dashboard…</div>}><AIUsage /></Suspense>} />
            <Route path="/ai-insights" element={<AIInsights />} />
            <Route path="/ai-chat" element={<Suspense fallback={<div role="status">Loading assistant…</div>}><AIChat /></Suspense>} />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  )
}
