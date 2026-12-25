import { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { financialAmount } from '../validations/transaction'
import { useAuth } from './useAuth'
import { GoalError, addContribution, withdrawContribution } from '../services/goal.service'
import type { FinancialGoal } from '../types/goal.types'

export function useGoalQuery<T>(load: (signal: AbortSignal) => Promise<T>, revision = 0) {
  const { verifySession } = useAuth()
  const [attempt, setAttempt] = useState(0)
  const [state, set] = useState<{ source?: typeof load, data?: T, error?: string, pending: boolean }>({ pending: true })
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      set(old => ({ source: load, data: old.source === load ? old.data : undefined, pending: true }))
      try {
        const data = await load(controller.signal)
        if (!controller.signal.aborted) set({ source: load, data, pending: false })
      } catch (e) {
        if (controller.signal.aborted) return
        const error = e as GoalError
        if (error.status === 401) void verifySession()
        set(old => ({ source: load, data: [401,403,404].includes(error.status) ? undefined : old.data,
          error: error.message, pending: false }))
      }
    }, 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [load, revision, attempt, verifySession])
  return { ...(state.source === load ? state : { pending: true, data: undefined, error: undefined }),
    retry: () => setAttempt(n => n + 1) }
}

export function useGoalRevision() {
  const [version, set] = useState(0)
  const refresh = useCallback(() => set(n => n + 1), [])
  useEffect(() => {
    window.addEventListener('transactions-changed', refresh)
    window.addEventListener('goals-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('transactions-changed', refresh)
      window.removeEventListener('goals-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  return [version, refresh] as const
}

// Treat persisted retry data as untrusted. Never submit a partial or unknown operation.
const retryFields = { id: z.uuid(), key: z.uuid() }
const body = { amount: financialAmount, notes: z.string().max(500).optional() }
const pendingRequest = z.discriminatedUnion('kind', [
  z.strictObject({ ...retryFields, kind: z.literal('Add Savings'), body: z.strictObject({ ...body, contributionDate: z.iso.date() }) }),
  z.strictObject({ ...retryFields, kind: z.literal('Withdraw'), body: z.strictObject({ ...body, withdrawalDate: z.iso.date() }) }),
])
type Pending = z.infer<typeof pendingRequest>
export type Intent = Omit<Extract<Pending, { kind: 'Add Savings' }>, 'key'> | Omit<Extract<Pending, { kind: 'Withdraw' }>, 'key'>
type Write = () => Promise<{ goal: FinancialGoal }>

export function useGoalMutations(userId: string, success: (goal: FinancialGoal, replay: boolean) => void) {
  const { verifySession } = useAuth()
  const storage = 'goal-pending:' + userId
  const [pending, setPending] = useState<Pending | null>(() => {
    try {
      const raw = sessionStorage.getItem(storage)
      return raw ? pendingRequest.parse(JSON.parse(raw)) : null
    } catch { return null }
  })
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<GoalError>()
  const [uncertain, mark] = useState(false)
  function clear() { setError(undefined); mark(false) }

  async function run(write: Write | Intent | Pending) {
    if (lock.current || uncertain || (pending && write !== pending)) return
    lock.current = true
    setBusy(true)
    setError(undefined)
    let operation: Pending | undefined
    try {
      let result: { goal: FinancialGoal }
      if (typeof write === 'function') result = await write()
      else {
        operation = 'key' in write ? write : { ...write, key: crypto.randomUUID() }
        sessionStorage.setItem(storage, JSON.stringify(operation))
        result = operation.kind === 'Add Savings'
          ? await addContribution(operation.id, operation.body, operation.key)
          : await withdrawContribution(operation.id, operation.body, operation.key)
        sessionStorage.removeItem(storage)
        setPending(null)
      }
      window.dispatchEvent(new Event('goals-changed'))
      success(result.goal, !!pending)
    } catch (e) {
      const failure = e instanceof GoalError ? e : new GoalError(400, 'Unable to prepare a safe request. Check browser storage.')
      if (failure.status === 401) void verifySession()
      if (!failure.status || failure.status >= 500 || failure.status === 408) {
        if (operation) setPending(operation)
        else mark(true)
      } else if (operation) {
        try { sessionStorage.removeItem(storage) } catch { /* Storage unavailable before dispatch. */ }
        setPending(null)
      }
      setError(failure)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { busy, error, run, clear, pending, uncertain }
}
export type Mutations = ReturnType<typeof useGoalMutations>
