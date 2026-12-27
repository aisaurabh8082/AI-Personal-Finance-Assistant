import { useEffect, useRef, useState } from 'react'
import { validRange, today } from '../components/reporting'
import { SessionExpired } from '../services/auth'
import { getInsightsStatus, getInsightsOptions, generateInsights, InsightsError,
  type InsightsStatus, type InsightsOptions, type Selection, type InsightsResult } from '../services/ai-insights.service'
import { useAuth } from './useAuth'

export function useAIInsights() {
  const { verifySession } = useAuth()
  const [revision, setRevision] = useState(0)
  const [status, setStatus] = useState<InsightsStatus>()
  const [options, setOptions] = useState<InsightsOptions>()
  const [filters, setFilters] = useState<Selection>({ template: 'COMPREHENSIVE_INSIGHTS', period: 'this_month' })
  const [result, setResult] = useState<InsightsResult>()
  const [error, setError] = useState<InsightsError>()
  const [busy, setBusy] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [retryAt, setRetryAt] = useState<number>()
  const active = useRef<AbortController | null>(null)

  useEffect(() => {
    const read = new AbortController()
    Promise.all([getInsightsStatus(read.signal), getInsightsOptions(read.signal)]).then(([state, opts]) => {
      if (read.signal.aborted) return
      setStatus(state)
      setOptions(opts)
      setFilters(old => revision && opts.templates.includes(old.template) && opts.periods.includes(old.period) ? old : {
        template: opts.templates.includes('COMPREHENSIVE_INSIGHTS') ? 'COMPREHENSIVE_INSIGHTS' : opts.defaultTemplate,
        period: opts.defaultPeriod })
    }).catch(reason => {
      if (read.signal.aborted) return
      if (reason instanceof SessionExpired) { setResult(undefined); void verifySession() }
      setError(reason instanceof InsightsError ? reason : new InsightsError('SESSION'))
    })
    return () => {
      read.abort()
      active.current?.abort()
      active.current = null
    }
  }, [revision, verifySession])

  useEffect(() => {
    if (!retryAt) return
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000))
      setSeconds(remaining)
      if (!remaining) setRetryAt(undefined)
    }, 250)
    return () => window.clearInterval(timer)
  }, [retryAt])

  const dates = { start: filters.startDate ?? '', end: filters.endDate ?? '' }
  const maxDate = options && options.custom.maxDate < today() ? options.custom.maxDate : today()
  const invalid = filters.period === 'custom' && (!options || !validRange(dates, maxDate) ||
    dates.start < options.custom.minDate || !(Date.parse(dates.end) - Date.parse(dates.start) < options.custom.maxDays * 86400000))
  const previous = result && (result.templateId !== filters.template || result.reportingPeriod.period !== filters.period ||
    (filters.period === 'custom' && (dates.start !== result.reportingPeriod.startInclusive ||
      Date.parse(result.reportingPeriod.endExclusive) - Date.parse(dates.end) !== 86400000)))
  const disabled = !status?.available || !options || busy || invalid || seconds > 0

  async function generate(forceRefresh=false) {
    if (disabled || active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError(undefined)
    try {
      const data = await generateInsights({...filters,forceRefresh}, controller.signal)
      if (active.current === controller) setResult(data)
    } catch (reason) {
      if (active.current !== controller) return
      if (reason instanceof SessionExpired) {
        setResult(undefined)
        setError(new InsightsError('SESSION'))
        void verifySession()
        return
      }
      const problem = reason instanceof InsightsError ? reason : new InsightsError('SERVER')
      setError(problem)
      if (problem.retryAt) {
        setSeconds(Math.max(0, Math.ceil((problem.retryAt - Date.now()) / 1000)))
        setRetryAt(problem.retryAt)
      }
      if (['AI_DISABLED','AI_NOT_CONFIGURED','AI_STRUCTURED_NOT_CONFIGURED','AI_UNSUPPORTED_STRUCTURED_MODEL',
        'AI_INVALID_API_KEY','AI_MODEL_UNAVAILABLE','AI_INSUFFICIENT_QUOTA'].includes(problem.code))
        setStatus(old => old && { ...old, available: false, reason: problem.code })
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false) }
    }
  }

  function cancel() {
    active.current?.abort()
    active.current = null
    setBusy(false)
    setError(new InsightsError('CANCELLED'))
  }

  function refresh() {
    setError(undefined)
    setStatus(undefined)
    setOptions(undefined)
    setRevision(old => old + 1)
  }
  return { status, options, filters, setFilters, result, error, busy, seconds, generate, cancel, refresh,
    previous, invalid, disabled, dates, maxDate }
}

export type InsightsState = ReturnType<typeof useAIInsights>
