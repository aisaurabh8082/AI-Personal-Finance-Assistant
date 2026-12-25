import { useGoalNotifications, enabled, goalSound, severityRank } from '../hooks/useGoalNotifications'
import { goalLink, type GoalNotice, type GoalNotices } from '../services/goal.service'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, CircleAlert, X } from 'lucide-react'
import { NotificationContext, highestEnabled, transitions } from '../hooks/useNotifications'
import { useAuth } from '../hooks/useAuth'
import type { BudgetAlert, BudgetOverview } from '../services/budget.service'
import { getNotificationPreferences, updateNotificationPreferences, PreferenceError, type Preferences } from '../services/notification.service'
import { createAlertSound, type AudioAvailability } from '../services/alertSound'
import { money, monthKey } from './finance'
import '../styles/notifications.css'

type Notice = BudgetAlert | GoalNotice

function Toast({ rows, dismiss }: { rows: Notice[], dismiss: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(dismiss, 9000)
    return () => clearTimeout(timer)
  }, [rows, dismiss])
  return <div className={'tx-notice budget-toast ' + rows[0].severity}>
    <button aria-label={'kind' in rows[0] ? 'Dismiss goal notification' : 'Dismiss budget notification'} onClick={dismiss}><X size={18} /></button>
    {rows.map(row => {
      if ('kind' in row) return <div key={row.id}>
        <strong>{row.title}</strong>
        <div>{row.message} {row.allocationShortfall && money(row.allocationShortfall)}</div>
        <Link to={goalLink(row)} onClick={dismiss}>View Goals</Link>
      </div>
      const Icon = row.severity === 'WARNING' ? AlertTriangle : CircleAlert
      return <div key={row.id}>
        <strong><Icon size={16} aria-hidden /> {row.categoryName ?? 'Monthly budget'}</strong>
        <div>{row.status === 'LIMIT_REACHED' ? 'Spending limit reached' : row.utilization + '% used'}
          {row.exceededAmount ? ' - ' + money(row.exceededAmount) + ' over limit'
            : row.status === 'APPROACHING_LIMIT' ? ' - ' + money(row.remaining) + ' remaining' : ''}</div>
        <Link to={'/budgets?month=' + row.month + '&budget=' + row.budgetId} onClick={dismiss}>View Budget</Link>
      </div>
    })}
  </div>
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { verifySession } = useAuth()
  const [prefs, setPrefs] = useState<Preferences>()
  const [error, setError] = useState('')
  const [revision, retry] = useState(0)
  const [availability, report] = useState<AudioAvailability>(() => typeof AudioContext === 'undefined' ? 'unsupported' : 'inactive')
  const [audio] = useState(() => createAlertSound(report))
  const [toast, show] = useState<Notice[]>([])
  const dismiss = useCallback(() => show([]), [])
  const previous = useRef<BudgetOverview | undefined>(undefined)
  const session = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    session.current = controller
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const value = await getNotificationPreferences(signal)
        if (!signal.aborted) setPrefs(value)
      } catch (reason) {
        if (signal.aborted) return
        if (reason instanceof PreferenceError && reason.status === 401) await verifySession()
        if (!signal.aborted) setError((reason as Error).message)
      }
    }, 0)
    return () => { clearTimeout(timer); controller.abort(); audio.dispose() }
  }, [audio, verifySession, revision])

  // A real gesture can unlock a previously enabled sound preference on a new page load.
  useEffect(() => {
    if (!prefs?.soundEnabled || availability !== 'inactive') return
    const unlock = () => { void audio.activate() }
    document.addEventListener('click', unlock, { once: true })
    return () => document.removeEventListener('click', unlock)
  }, [prefs, availability, audio])

  const announce = useCallback((rows: GoalNotice[], current: GoalNotices) => {
    if (!prefs) return
    show(old => {
      const kept = old.flatMap<Notice>(row => {
        if (!('kind' in row)) return [row]
        if (!enabled(row, prefs)) return []
        if (row.kind === 'MILESTONE') return rows.some(r => r.goalId === row.goalId && r.kind === row.kind) ? [] : [row]
        return current.alerts.filter(active => active.id === row.id)
      })
      return [...kept, ...(prefs.toastEnabled ? rows : [])].sort((a,b) => severityRank[a.severity] - severityRank[b.severity])
    })
    const sound = goalSound(rows, prefs)
    if (sound) audio.play(sound, prefs.volume)
  }, [prefs, audio])
  const goals = useGoalNotifications(prefs, announce)

  const observe = useCallback((data: BudgetOverview) => {
    if (!prefs || data.month !== monthKey(new Date()) || data === previous.current) return
    const rows = transitions(previous.current, data)
    previous.current = data
    if (!rows.length) {
      show(old => old.filter(row => 'kind' in row || data.alerts.some(active => active.id === row.id)))
      return
    }
    if (prefs.toastEnabled) show(old => [...old.filter(row => 'kind' in row), ...rows]
      .sort((a,b) => severityRank[a.severity] - severityRank[b.severity]))
    const sound = highestEnabled(rows, prefs)
    if (sound) audio.play(sound, prefs.volume)
  }, [prefs, audio])

  async function save(changes: Preferences) {
    const signal = session.current!.signal
    try {
      const value = await updateNotificationPreferences(changes, signal)
      if (signal.aborted) return
      setPrefs(value)
      if (!value.toastEnabled) dismiss()
      if (!value.soundEnabled || !value.volume) audio.stop()
    } catch (reason) {
      if (!signal.aborted && reason instanceof PreferenceError && reason.status === 401) await verifySession()
      throw reason
    }
  }

  return <NotificationContext.Provider value={{
    goals, prefs, error, retry: () => { setError(''); retry(n => n + 1) }, save, observe,
    availability, activate: audio.activate,
    preview: async (kind, volume) => {
      if (volume && await audio.activate()) { audio.stop(); audio.play(kind, volume) }
    },
  }}>
    {children}
    <div role="status" aria-live="polite" aria-atomic="true" className="budget-live">
      {toast.length > 0 && <Toast rows={toast} dismiss={dismiss} />}
    </div>
  </NotificationContext.Provider>
}
