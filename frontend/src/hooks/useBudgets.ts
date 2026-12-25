import { useEffect, useRef, useState } from 'react'
import { useAuth } from './useAuth'
import { useTransactionRevision } from './useTransactions'
import { BudgetApiError, getBudgetOverview, type BudgetOverview } from '../services/budget.service'

type Result = { month: string, revision: number, data?: BudgetOverview, error?: string }

export function useBudgets(month: string) {
  const { verifySession } = useAuth()
  const [revision, change] = useTransactionRevision()
  const [result, set] = useState<Result>()
  if (result && result.month !== month) set(undefined)
  const current = result?.month === month ? result : undefined
  const pending = !!month && current?.revision !== revision

  useEffect(() => {
    if (!month) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const data = await getBudgetOverview(month, signal)
        if (!signal.aborted) set({ month, revision, data })
      } catch (reason) {
        if (signal.aborted) return
        const error = reason instanceof BudgetApiError ? reason : new BudgetApiError(0)
        if (error.status === 401) await verifySession()
        if (!signal.aborted) set({ month, revision, error: error.message })
      }
    }, 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [month, revision, verifySession])

  useEffect(() => {
    const invalidate = (event: Event) => {
      if ((event as CustomEvent<string>).detail === month) change(n => n + 1)
    }
    window.addEventListener('budget-changed', invalidate)
    return () => window.removeEventListener('budget-changed', invalidate)
  }, [month, change])

  return {
    data: current?.data, loading: pending && !current?.data, refreshing: pending && !!current?.data,
    error: pending ? undefined : current?.error, refresh: () => change(n => n + 1),
  }
}

export type Saved = (message: string) => void
export function useBudgetMutations(saved: Saved) {
  const { verifySession } = useAuth()
  const mounted = useRef(false)
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, block] = useState(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function run(month: string, action: string, write: () => Promise<unknown>) {
    if (lock.current || uncertain) return
    lock.current = true
    setBusy(true)
    setError('')
    const refresh = () => window.dispatchEvent(new CustomEvent('budget-changed', { detail: month }))
    try {
      await write()
      refresh()
      if (mounted.current) saved('Budget ' + action + ' for ' + month + '.')
    } catch (reason) {
      const failure = reason instanceof BudgetApiError ? reason : new BudgetApiError(0)
      const unknown = !failure.status || failure.status >= 500 || failure.status === 408
      if (unknown || failure.status === 409 || failure.status === 404) refresh()
      if (!mounted.current) return
      if (failure.status === 401) await verifySession()
      if (!mounted.current) return
      if (unknown) {
        block(true)
        setError('Change unconfirmed. Close this dialog and review ' + month + ' before trying again.')
      } else {
        setError(failure.message)
        return failure.fields
      }
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return { busy, uncertain, error, run }
}
