import { useEffect, useRef, useState } from 'react'
import { getGoalNotifications, GoalError, type GoalNotice, type GoalNotices } from '../services/goal.service'
import type { Preferences } from '../services/notification.service'
import type { Sound } from '../services/alertSound'
import { today } from '../validations/transaction'
import { useAuth } from './useAuth'

export const severityRank = { CRITICAL: 0, WARNING: 1, INFO: 2, ACHIEVEMENT: 3 }

export function enabled(row: GoalNotice, prefs: Preferences) {
  if (row.kind === 'MILESTONE') return prefs.goalMilestoneNotificationsEnabled
  if (row.kind === 'SHORTFALL') return prefs.goalShortfallNotificationsEnabled
  return prefs.goalDeadlineNotificationsEnabled
}

export function goalSound(rows: GoalNotice[], prefs: Preferences): Sound | undefined {
  if (!prefs.soundEnabled || !prefs.volume) return
  for (const row of rows) {
    if (!enabled(row, prefs)) continue
    if (row.kind === 'MILESTONE') {
      if (prefs.goalMilestoneSoundEnabled) return row.milestonePercentage === 100 ? 'COMPLETION' : 'MILESTONE'
    } else if (row.kind === 'SHORTFALL' || prefs.goalDeadlineSoundEnabled) {
      if (row.severity === 'CRITICAL' && prefs.criticalSoundEnabled) return 'EXCEEDED'
      if (row.severity === 'WARNING' && prefs.warningSoundEnabled) return 'APPROACHING_LIMIT'
    }
  }
}

// Mounted once per authenticated account. Only successful reads advance the baseline.
export function useGoalNotifications(prefs: Preferences | undefined, announce: (rows: GoalNotice[], current: GoalNotices) => void) {
  const { verifySession } = useAuth()
  const [state, set] = useState<{ data?: GoalNotices, error?: string }>({})
  const [revision, setRevision] = useState(0)
  const seen = useRef(new Set<string>())
  const initialized = useRef(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    let date = today()
    const refresh = () => {
      request.current?.abort()
      setRevision(n => n + 1)
    }
    const check = () => {
      if (date === today()) return
      date = today()
      window.dispatchEvent(new Event('goals-changed'))
    }
    const timer = window.setInterval(check, 60000)
    window.addEventListener('focus', check)
    window.addEventListener('goals-changed', refresh)
    window.addEventListener('savings-changed', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('goals-changed', refresh)
      window.removeEventListener('savings-changed', refresh)
    }
  }, [])

  useEffect(() => {
    if (!prefs) return
    const controller = new AbortController()
    request.current = controller
    const timer = window.setTimeout(async () => {
      try {
        const data = await getGoalNotifications(controller.signal)
        if (controller.signal.aborted) return
        const rows = [...data.alerts, ...data.achievements]
        const fresh = rows.filter(row => !seen.current.has(row.id) && enabled(row, prefs))
        if (!data.alerts.some(row => row.kind === 'SHORTFALL')) seen.current.delete('allocation-shortfall')
        for (const row of rows) seen.current.add(row.id)
        const highest = new Map<string, GoalNotice>()
        for (const row of fresh) {
          const key = row.kind === 'MILESTONE' ? 'milestone:' + row.goalId : row.id
          if (!highest.has(key) || (highest.get(key)?.milestonePercentage ?? 0) < (row.milestonePercentage ?? 0)) highest.set(key, row)
        }
        const changes = [...highest.values()].sort((a,b) => severityRank[a.severity] - severityRank[b.severity])
        announce(initialized.current ? changes : [], data)
        initialized.current = true
        set({ data })
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof GoalError && error.status === 401) void verifySession()
        set(old => ({ ...old, error: 'Goal notifications unavailable.' }))
      }
    }, 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [prefs, announce, revision, verifySession])
  return { ...state, refresh: () => setRevision(n => n + 1) }
}
