import { z } from 'zod'
import { apiRequest } from './api'

const preferences = z.strictObject({
  goalMilestoneNotificationsEnabled: z.boolean(),
  goalMilestoneSoundEnabled: z.boolean(),
  goalDeadlineNotificationsEnabled: z.boolean(),
  goalDeadlineSoundEnabled: z.boolean(),
  goalShortfallNotificationsEnabled: z.boolean(),
  soundEnabled: z.boolean(), warningSoundEnabled: z.boolean(), criticalSoundEnabled: z.boolean(),
  toastEnabled: z.boolean(), volume: z.int().min(0).max(100),
})
export type Preferences = z.infer<typeof preferences>
export const defaults: Preferences = {
  goalMilestoneNotificationsEnabled: true,
  goalMilestoneSoundEnabled: true,
  goalDeadlineNotificationsEnabled: true,
  goalDeadlineSoundEnabled: false,
  goalShortfallNotificationsEnabled: true,
  soundEnabled: false, warningSoundEnabled: true, criticalSoundEnabled: true, toastEnabled: true, volume: 60,
}
const goalDefaults = Object.fromEntries(Object.entries(defaults).filter(([key]) => key.startsWith('goal')))
const response = z.object({ status: z.literal('success'), data: z.object({ preferences: z.preprocess(value => value && typeof value === 'object' ? { ...goalDefaults, ...value } : value, preferences) }) })

export class PreferenceError extends Error {
  status: number
  constructor(status: number) {
    super(status === 401 ? 'Your session has expired.' : status === 403 ? 'Access denied. Check your permissions.'
      : status === 400 ? 'Check the switches and choose a whole volume from 0 to 100.'
        : 'Could not confirm notification preferences. Check your connection and try again.')
    this.status = status
  }
}

async function request(signal?: AbortSignal, changes?: Partial<Preferences>) {
  const timeout = AbortSignal.timeout(15000)
  try {
    const result = await apiRequest('/api/settings/notifications', {
      credentials: 'include', cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ...(changes ? { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes) } : { method: 'GET' }),
    })
    if (!result.ok) throw new PreferenceError(result.status)
    return response.parse(await result.json()).data.preferences
  } catch (reason) {
    if (reason instanceof PreferenceError) throw reason
    throw new PreferenceError(0)
  }
}
export const getNotificationPreferences = (signal?: AbortSignal) => request(signal)
export function updateNotificationPreferences(changes: Partial<Preferences>, signal?: AbortSignal) {
  const parsed = preferences.partial().safeParse(changes)
  if (!parsed.success || !Object.keys(changes).length) throw new PreferenceError(400)
  return request(signal, parsed.data)
}
