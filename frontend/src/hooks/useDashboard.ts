import { useEffect, useState } from 'react'
import { useTransactionRevision } from './useTransactions'
import { useAuth } from './useAuth'
import { SessionExpired } from '../services/auth'
import { fetchDashboard, type DashboardData } from '../services/dashboard'

type Result = { key: string, revision: number, data?: DashboardData, error?: string }

export function useDashboard(month: string) {
  const { session, verifySession } = useAuth()
  const userId = session.status === 'authenticated' ? session.user.id : null
  const key = userId && userId + '/' + month
  const [revision, setRevision] = useTransactionRevision()
  const [result, setResult] = useState<Result>()
  // Discard the previous account/month before committing a new view.
  if (result && result.key !== key) setResult(undefined)
  const current = result?.key === key ? result : undefined
  useEffect(() => {
    const invalidate = (event: Event) => {
      if ((event as CustomEvent<string>).detail === month) setRevision(n => n + 1)
    }
    const update = () => setRevision(n => n + 1)
    window.addEventListener('goals-changed', update)
    window.addEventListener('budget-changed', invalidate)
    return () => {
      window.removeEventListener('budget-changed', invalidate)
      window.removeEventListener('goals-changed', update)
    }
  }, [month, setRevision])
  const pending = !!key && current?.revision !== revision

  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const { signal } = controller
    // Defer dispatch so StrictMode's discarded mount never sends a request.
    const timer = window.setTimeout(async () => {
      try {
        const data = await fetchDashboard(month, signal)
        if (!signal.aborted) setResult({ key, revision, data })
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof SessionExpired) await verifySession()
        if (!signal.aborted) setResult({ key, revision, error: (error as Error).message })
      }
    }, 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [key, month, revision, verifySession])

  return {
    data: current?.data,
    error: pending ? undefined : current?.error,
    loading: pending && !current?.data,
    refreshing: pending && !!current?.data,
    invalidate: () => setRevision(n => n + 1),
    refresh: () => { if (key && !pending) setRevision(revision + 1) },
  }
}
