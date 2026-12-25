import type { useGoalNotifications } from './useGoalNotifications'
import { createContext, useContext } from 'react'
import type { BudgetOverview, BudgetAlert, BudgetStatus } from '../services/budget.service'
import type { Preferences } from '../services/notification.service'
import type { AudioAvailability, Sound } from '../services/alertSound'

const rank: Record<BudgetStatus, number> = { ON_TRACK: 0, APPROACHING_LIMIT: 1, LIMIT_REACHED: 2, EXCEEDED: 3 }

export function transitions(previous: BudgetOverview | undefined, data: BudgetOverview) {
  if (!previous || previous.month !== data.month) return []
  const identity = (row: BudgetAlert) => row.budgetType + ':' + row.budgetId
  // A missing alert means either on track or a new budget. Both start at rank zero.
  const last = new Map(previous.alerts.map(row => [identity(row), rank[row.status]]))
  const unique = new Map(data.alerts.map(row => [identity(row), row]))
  return [...unique.values()].filter(row => rank[row.status] > (last.get(identity(row)) ?? 0))
    .sort((a, b) => rank[b.status] - rank[a.status])
}

export function highestEnabled(rows: BudgetAlert[], prefs: Preferences) {
  if (!prefs.soundEnabled || !prefs.volume) return
  return rows.find(row => row.severity === 'WARNING' ? prefs.warningSoundEnabled : prefs.criticalSoundEnabled)?.status
}

type Notifications = {
  goals: ReturnType<typeof useGoalNotifications>
  prefs?: Preferences
  error: string
  retry: () => void
  save: (changes: Preferences) => Promise<void>
  availability: AudioAvailability
  activate: () => Promise<boolean>
  preview: (kind: Sound, volume: number) => void
  observe: (data: BudgetOverview) => void
}
export const NotificationContext = createContext<Notifications | null>(null)
export function useNotifications() {
  const value = useContext(NotificationContext)
  if (!value) throw Error('NotificationProvider is required')
  return value
}
