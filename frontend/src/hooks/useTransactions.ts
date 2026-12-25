import { useEffect, useRef, useState } from 'react'
import { useAuth } from './useAuth'
import type { TransactionQuery } from './useTransactionFilters'
import { transactionParams, getTransactions, getTransactionSummary, getTransactionById, TransactionApiError } from '../services/transaction.service'

function useRead<T>(key: string, revision: number, load: (key: string, signal: AbortSignal) => Promise<T>) {
  const { verifySession } = useAuth()
  const [result, setResult] = useState<{ key: string, revision: number, data?: T, error?: TransactionApiError }>()
  // Closing and reopening the same editor must fetch a fresh defaultValues snapshot.
  if (result && result.key !== key) setResult(undefined)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const data = await load(key, signal)
        if (!signal.aborted) setResult({ key, revision, data })
      } catch (reason) {
        if (signal.aborted) return
        const error = reason instanceof TransactionApiError ? reason : new TransactionApiError(0)
        if (error.status === 401) await verifySession()
        if (!signal.aborted) setResult({ key, revision, error })
      }
    }, 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [key, revision, load, verifySession])
  const current = result?.key === key && result.revision === revision ? result : undefined
  return { data: current?.data, error: current?.error, loading: !!key && !current }
}

export function useTransactionSummary(period: string, revision: number) {
  return useRead(period, revision, getTransactionSummary)
}

// A write can settle after browser Back has unmounted its dialog.
export function useTransactionRevision() {
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const invalidate = () => setRevision(n => n + 1)
    window.addEventListener('transactions-changed', invalidate)
    return () => window.removeEventListener('transactions-changed', invalidate)
  }, [])
  return [revision, setRevision] as const
}

export function useTransactions(query: TransactionQuery, paused: boolean, categoryRevision: number) {
  const [revision, setRevision] = useTransactionRevision()
  const history = useRead(paused ? '' : transactionParams(query), revision + categoryRevision, getTransactions)
  const summary = useTransactionSummary(new URLSearchParams(query.period).toString(), revision)
  return { history, summary, refresh: () => setRevision(n => n + 1) }
}

export function useTransactionDetails(id: string) {
  const [revision, setRevision] = useState(0)
  return { ...useRead(id, revision, getTransactionById), retry: () => setRevision(n => n + 1) }
}

export type MutationResult = { message: string, month?: string, id?: string, keepOpen?: boolean, saved: boolean }
export type MutationHandler = (result: MutationResult) => void

export function useTransactionMutations(onResult: MutationHandler) {
  const { verifySession } = useAuth()
  const lock = useRef(false)
  const mounted = useRef(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function run(write: () => Promise<MutationResult>, month: string) {
    if (lock.current || uncertain) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const result = await write()
      window.dispatchEvent(new Event('savings-changed'))
      if (mounted.current) onResult(result)
      else window.dispatchEvent(new Event('transactions-changed'))
    } catch (reason) {
      if (!mounted.current) {
        window.dispatchEvent(new Event('transactions-changed'))
        return
      }
      const failure = reason instanceof TransactionApiError ? reason : new TransactionApiError(0)
      if (failure.status === 401) await verifySession()
      if (!mounted.current) return
      if (failure.status === 404) {
        onResult({ saved: false, message: failure.message })
      } else if (!failure.status || failure.status >= 500) {
        // A lost response can follow a committed write. Never replay it.
        const message = failure.message + ' Change unconfirmed. Review ' + month + ' before submitting again.'
        setUncertain(true)
        setError(message)
        onResult({ saved: false, message, month, keepOpen: true })
      } else {
        setError(failure.message)
        return failure.fields
      }
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return { busy, error, uncertain, run }
}
