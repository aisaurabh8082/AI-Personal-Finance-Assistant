import { StrictMode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { AppRoutes } from '../src/AppRoutes'
import { monthKey } from '../src/components/finance'
import { createAlertSound } from '../src/services/alertSound'
import { defaults } from '../src/services/notification.service'
import { highestEnabled, transitions } from '../src/hooks/useNotifications'
import type { BudgetAlert, BudgetOverview } from '../src/services/budget.service'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const month = monthKey(new Date())
const id = crypto.randomUUID()
const other = crypto.randomUUID()
const prefs = { ...defaults, soundEnabled: true, volume: 40 }
function alert(status: BudgetAlert['status'], budgetId = id): BudgetAlert {
  return { id: budgetId + status, budgetId, budgetType: 'MONTHLY_BUDGET', month, status,
    title: status, message: 'Alert', amount: '100.00', spent: '80.00', remaining: '20.00',
    utilization: '80.00', severity: status === 'APPROACHING_LIMIT' ? 'WARNING' : 'CRITICAL',
    ...(status === 'EXCEEDED' && { exceededAmount: '0.01' }) }
}
function overview(...alerts: BudgetAlert[]): BudgetOverview {
  return { month, currency: 'INR', categoryBudgetCount: 0, exceededCategoryBudgetCount: 0,
    totalExpenses: '80.00', overallBudget: null, categoryBudgets: [], alerts }
}

test('each upward crossing, rearming, deletion and month baseline use budget identity', () => {
  const levels = [overview(), overview(alert('APPROACHING_LIMIT')), overview(alert('LIMIT_REACHED')), overview(alert('EXCEEDED'))]
  levels.forEach((before, i) => levels.forEach((after, j) => {
    expect(transitions(before, after)).toHaveLength(j > i ? 1 : 0)
  }))
  expect(transitions(undefined, levels[3])).toEqual([])
  expect(transitions({ ...levels[0], month: '2020-01' }, levels[3])).toEqual([])
  expect(transitions(levels[3], overview(alert('APPROACHING_LIMIT', other)))).toHaveLength(1)
  expect(transitions(levels[0], overview(alert('EXCEEDED'), alert('EXCEEDED')))).toHaveLength(1)
})

test('batch selects the highest enabled sound independently of toast choice', () => {
  const rows = transitions(overview(), overview(alert('APPROACHING_LIMIT'), alert('LIMIT_REACHED', other), alert('EXCEEDED', crypto.randomUUID())))
  expect(highestEnabled(rows, prefs)).toBe('EXCEEDED')
  expect(highestEnabled(rows, { ...prefs, criticalSoundEnabled: false })).toBe('APPROACHING_LIMIT')
  expect(highestEnabled(rows, { ...prefs, toastEnabled: false, warningSoundEnabled: false })).toBe('EXCEEDED')
  expect(highestEnabled(rows, { ...prefs, volume: 0 })).toBeUndefined()
  expect(highestEnabled(rows, defaults)).toBeUndefined()
})

function mockAudio() {
  const ramp = vi.fn()
  const start = vi.fn()
  const close = vi.fn(async () => {})
  const resume = vi.fn(async () => {})
  const audio = { state: 'suspended', currentTime: 0, destination: {}, close,
    resume: async () => { await resume(); audio.state = 'running' },
    createOscillator: () => ({ frequency: { value: 0 }, start, stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn() }),
    createGain: () => ({ gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: ramp }, connect: vi.fn(), disconnect: vi.fn() }),
  }
  vi.stubGlobal('AudioContext', class { constructor() { return audio } })
  return { audio, ramp, start, close, resume }
}

test('unsupported, suspended, rejected and failed playback are safe and resources close', async () => {
  const report = vi.fn()
  vi.stubGlobal('AudioContext', undefined)
  const sound = createAlertSound(report)
  expect(await sound.activate()).toBe(false)
  expect(report).toHaveBeenCalledWith('unsupported')
  const { audio, ramp, start, close, resume } = mockAudio()
  resume.mockRejectedValueOnce(Error('blocked'))
  expect(await sound.activate()).toBe(false)
  sound.play('EXCEEDED', 40)
  expect(start).not.toHaveBeenCalled()
  expect(await sound.activate()).toBe(true)
  sound.play('EXCEEDED', 0)
  expect(start).not.toHaveBeenCalled()
  sound.play('EXCEEDED', 40)
  sound.play('APPROACHING_LIMIT', 40)
  expect(start).toHaveBeenCalledTimes(3)
  expect(ramp.mock.calls[0][0]).toBeCloseTo(0.048)
  sound.stop()
  audio.createGain = () => { throw Error('unavailable') }
  sound.play('LIMIT_REACHED', 40)
  expect(report).toHaveBeenLastCalledWith('failed')
  sound.dispose()
  expect(close).toHaveBeenCalledTimes(1)
})

const ok = (data: object) => Response.json({ status: 'success', data })
function setup(initial = defaults) {
  const user = { id: crypto.randomUUID(), email: 'test@example.test', fullName: 'Test User' }
  const read = vi.fn(() => ok({ preferences: initial }))
  const budgets = vi.fn(() => ok(overview()))
  const write = vi.fn()
  vi.stubGlobal('fetch', async (url: string, opts: RequestInit) => {
    if (url.endsWith('/me')) return ok({ user })
    if (url.includes('/api/budgets')) return budgets()
    if (opts.method === 'PATCH') return write(JSON.parse(String(opts.body)))
    return read()
  })
  const view = render(<StrictMode><MemoryRouter initialEntries={['/settings']}><AppRoutes /></MemoryRouter></StrictMode>)
  return { read, budgets, write, user, view }
}

test('controls, previews, failed save, persistence confirmation and unsaved reset', async () => {
  const { start } = mockAudio()
  const { write, read } = setup()
  await screen.findByText('Loading notification preferences...')
  const sound = await screen.findByLabelText('Enable sound alerts')
  const volume = screen.getByRole<HTMLInputElement>('slider')
  expect(volume.matches(':disabled')).toBe(true)
  fireEvent.click(sound)
  await screen.findByText('Sound activated in this tab.')
  fireEvent.change(volume, { target: { value: '40' } })
  for (const label of ['Preview warning', 'Preview limit reached', 'Preview critical'])
    fireEvent.click(screen.getByText(label))
  await waitFor(() => expect(start).toHaveBeenCalledTimes(7))
  for (const name of ['Enable warning sound', 'Enable critical sound', 'Enable toast notifications'])
    fireEvent.click(screen.getByLabelText(name))
  const changes = { ...prefs, warningSoundEnabled: false, criticalSoundEnabled: false, toastEnabled: false }
  write.mockReturnValueOnce(Response.json({}, { status: 403 })).mockReturnValueOnce(ok({ preferences: changes }))
  fireEvent.click(screen.getByText('Save Preferences'))
  await screen.findByText(/Access denied/)
  expect(volume.value).toBe('40')
  expect(write).toHaveBeenCalledWith(changes)
  fireEvent.click(screen.getByText('Save Preferences'))
  await screen.findByText('Notification preferences saved.')
  fireEvent.click(screen.getByText('Reset Defaults'))
  expect(volume.value).toBe('60')
  expect(volume.matches(':disabled')).toBe(true)
  expect(read).toHaveBeenCalledTimes(1)
  expect(write).toHaveBeenCalledTimes(2)
})

test('Strict Mode, refresh failure, repeated readings, simultaneous transitions and account change', async () => {
  const { start, close } = mockAudio()
  const { budgets, user } = setup(prefs)
  const initial = overview(alert('APPROACHING_LIMIT'))
  budgets.mockImplementation(() => ok(initial))
  await screen.findByLabelText('Current budget alerts, 1 active')
  fireEvent.click(await screen.findByText('Activate sound'))
  await screen.findByText('Sound activated in this tab.')
  expect(start).not.toHaveBeenCalled()
  const refresh = () => fireEvent(window, new Event('transactions-changed'))
  budgets.mockReturnValueOnce(Response.json({}, { status: 503 }))
  refresh()
  await screen.findByLabelText('Current budget alerts')
  refresh()
  await screen.findByLabelText('Current budget alerts, 1 active')
  expect(start).not.toHaveBeenCalled()
  budgets.mockImplementation(() => ok(overview(alert('LIMIT_REACHED'), alert('EXCEEDED', other))))
  refresh()
  fireEvent.click(await screen.findByLabelText('Dismiss budget notification'))
  expect(start).toHaveBeenCalledTimes(3)
  refresh()
  await waitFor(() => expect(budgets).toHaveBeenCalledTimes(5))
  expect(start).toHaveBeenCalledTimes(3)
  expect(screen.queryByLabelText('Dismiss budget notification')).toBeNull()
  user.id = crypto.randomUUID()
  fireEvent.focus(window)
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1))
  await screen.findByLabelText('Current budget alerts, 2 active')
  expect(start).toHaveBeenCalledTimes(3)
})
