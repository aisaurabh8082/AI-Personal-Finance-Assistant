import { useEffect, useState } from 'react'
import { useAuth } from './useAuth'
import { useTransactionRevision } from './useTransactions'
import { SessionExpired } from '../services/auth'
import { getAnalytics, type AnalyticsRequest, type AnalyticsResponse } from '../services/analytics.service'
export function useAnalytics(input: AnalyticsRequest) { const { session, verifySession } = useAuth(); const [revision, setRevision] = useTransactionRevision(); const user = session.status === 'authenticated' ? session.user.id : null; const key = user + '/' + JSON.stringify(input) + '/' + revision; const [result, setResult] = useState<{ key: string; data?: AnalyticsResponse; error?: string }>(); const current = result?.key === key ? result : undefined
  useEffect(() => { if (!user) return; const controller = new AbortController(); const timer = window.setTimeout(async () => { try { const data = await getAnalytics(input, controller.signal); if (!controller.signal.aborted) setResult({ key, data }) } catch (error) { if (controller.signal.aborted) return; if (error instanceof SessionExpired) await verifySession(); if (!controller.signal.aborted) setResult({ key, error: (error as Error).message }) } }, 0); return () => { clearTimeout(timer); controller.abort() } }, [key, user, JSON.stringify(input), verifySession])
  return { data: current?.data, error: current?.error, loading: !!user && !current?.data && !current?.error, refreshing: !!user && !!current?.data && !current?.error, refresh: () => setRevision(n => n + 1), retry: () => setRevision(n => n + 1) }
}
