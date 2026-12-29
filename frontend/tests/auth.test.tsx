import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { AppRoutes } from '../src/AppRoutes'

const user = { id: crypto.randomUUID(), fullName: 'Test Member', email: 'member@example.test' }
const success = { status: 'success', data: { user } }
const reply = (status: number, body: object = {}) => Response.json(body, { status })
const api = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal('fetch', (url: string, options: RequestInit) => {
    if (url.includes('/api/dashboard/analytics?')) return Promise.resolve(reply(200, { status: 'success', data: {} }))
    if (url.endsWith('/goals/notifications')) return Promise.resolve(reply(200, { status: 'success', data: { alerts: [], achievements: [] } }))
    if (url.endsWith('/settings/notifications')) return Promise.resolve(reply(200, { status: 'success', data: { preferences: { soundEnabled: false, warningSoundEnabled: true, criticalSoundEnabled: true, toastEnabled: true, volume: 60 } } }))
    if (url.includes('/api/budgets?')) return Promise.resolve(reply(200, { status: 'success', data: {
      month: new URL(url).searchParams.get('month'), alerts: [], totalExpenses: '0.00', currency: 'INR',
      overallBudget: null, categoryBudgets: [], categoryBudgetCount: 0, exceededCategoryBudgetCount: 0,
    } }))
    if (!url.includes('/api/dashboard?')) return api(url, options)
    const month = new URL(url, 'http://localhost').searchParams.get('month')!
    const cashFlow = Array.from({ length: 6 }, (_, i) => {
      const date = new Date(month + '-01')
      date.setUTCMonth(date.getUTCMonth() + i - 5)
      return { month: date.toISOString().slice(0, 7), income: '0.00', expenses: '0.00' }
    })
    return Promise.resolve(reply(200, { status: 'success', data: {
      month, budget: { month, alerts: [], totalExpenses: '0.00', currency: 'INR', overallBudget: null, categoryBudgets: [], categoryBudgetCount: 0, exceededCategoryBudgetCount: 0 }, cashFlow, recentTransactions: [], spendingBreakdown: [],
      summary: { totalBalance: '0.00', openingBalance: '0.00', closingBalance: '0.00', monthlyIncome: '0.00', monthlyExpenses: '0.00', netSavings: '0.00', savingsRate: null },
    } }))
  })
  api.mockReset().mockImplementation(async () => reply(401))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function open(path = '/login') {
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>)
  return userEvent.setup()
}

async function submit() {
  const email = await screen.findByLabelText('Email address')
  fireEvent.change(email, { target: { value: user.email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: '  secret input  ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
}

test('waits for initial verification before redirecting protected routes', async () => {
  const initial = Promise.withResolvers<Response>()
  api.mockReturnValueOnce(initial.promise)
  open('/dashboard')
  expect(screen.getByRole('status').textContent).toContain('Checking')
  expect(screen.queryByText(/Welcome/)).toBeNull()
  initial.resolve(reply(401))
  await screen.findByText('Welcome back')
})

test('required fields and UTF-8 byte limit prevent submission', async () => {
  const actions = open()
  const button = await screen.findByRole('button', { name: 'Sign In' })
  await actions.click(button)
  await screen.findByText('Enter a valid email address.')
  await screen.findByText('Enter your password.')
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'é'.repeat(37) } })
  await actions.click(button)
  await screen.findByText('Your password exceeds 72 bytes.')
  expect(api).toHaveBeenCalledTimes(1)
})

test('keyboard toggles password visibility without submitting', async () => {
  const actions = open()
  const field = await screen.findByLabelText('Password')
  const toggle = screen.getByRole('button', { name: 'Show password' })
  toggle.focus()
  await actions.keyboard('{Enter}')
  expect(field.getAttribute('type')).toBe('text')
  await actions.keyboard(' ')
  expect(field.getAttribute('type')).toBe('password')
  expect(api).toHaveBeenCalledTimes(1)
})

test('sign in preserves whitespace, prevents double submit and verifies the cookie', async () => {
  const login = Promise.withResolvers<Response>()
  api.mockResolvedValueOnce(reply(401)).mockReturnValueOnce(login.promise).mockResolvedValueOnce(reply(200, success))
  open()
  await submit()
  const busy = await screen.findByRole('button', { name: /Signing in/ })
  expect(busy.hasAttribute('disabled')).toBe(true)
  fireEvent.submit(busy.closest('form')!)
  expect(api).toHaveBeenCalledTimes(2)
  const options = api.mock.calls[1][1]!
  expect(options.credentials).toBe('include')
  expect(JSON.parse(String(options.body)).password === '  secret input  ').toBe(true)
  login.resolve(reply(200, success))
  await screen.findByText(user.email)
  expect(api).toHaveBeenCalledTimes(3)
})

test.each([
  [400, /Check your details/], [401, /Invalid email or password/],
  [403, /Request blocked/], [429, /Too many attempts/], [500, /server could not/],
] as const)('login handles HTTP %i without revealing server details', async (status, message) => {
  api.mockResolvedValueOnce(reply(401)).mockResolvedValueOnce(reply(status, { message: 'private' }))
  open()
  await submit()
  expect((await screen.findByRole('alert')).textContent).toMatch(message)
  expect(screen.queryByText('private')).toBeNull()
})

test('blocked cookies prevent a false login success', async () => {
  api.mockResolvedValueOnce(reply(401)).mockResolvedValueOnce(reply(200, success))
  open()
  await submit()
  await screen.findByText(/Allow cookies/)
  expect(screen.queryByText(user.email)).toBeNull()
})

test('a network failure allows retry without assuming a guest session', async () => {
  api.mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(reply(200, success))
  const actions = open('/dashboard')
  await screen.findByText(/Could not reach/)
  await actions.click(screen.getByText('Try again'))
  await screen.findByText(user.email)
})

test.each(['/', '/login', '/register'])('authenticated users bypass %s', async path => {
  api.mockResolvedValueOnce(reply(200, success))
  open(path)
  await screen.findByText(/Good (morning|afternoon|evening), Test!/)
})

test('failed logout retains identity and confirmed logout clears it', async () => {
  api.mockResolvedValueOnce(reply(200, success)).mockResolvedValueOnce(reply(500))
    .mockResolvedValueOnce(reply(200, { status: 'success' }))
  const actions = open('/dashboard')
  await actions.click(await screen.findByText('Logout'))
  await screen.findByText(/Logout could not be confirmed/)
  screen.getByText(user.email)
  await actions.click(screen.getByText('Logout'))
  await screen.findByText('Welcome back')
  expect(screen.queryByText(user.email)).toBeNull()
})

test('a stale session read cannot restore a logged-out user', async () => {
  const pending = Promise.withResolvers<Response>()
  api.mockResolvedValueOnce(reply(200, success)).mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(reply(200, { status: 'success' }))
  open('/dashboard')
  const button = await screen.findByText('Logout')
  // The dashboard can render before AuthProvider installs its focus listener.
  // Start logout only once the second session read is actually in flight.
  await waitFor(() => {
    if (api.mock.calls.length === 1) fireEvent.focus(window)
    expect(api).toHaveBeenCalledTimes(2)
    expect(api.mock.calls[1]![0]).toEqual(api.mock.calls[0]![0])
  })
  fireEvent.click(button)
  await screen.findByText('Welcome back')
  await act(async () => { pending.resolve(reply(200, success)) })
  screen.getByText('Welcome back')
})

test('registration reports duplicate email then redirects after a corrected submission', async () => {
  api.mockResolvedValueOnce(reply(401)).mockResolvedValueOnce(reply(409))
    .mockResolvedValueOnce(reply(201, { ...success, message: 'Account created' }))
  const actions = open('/register')
  const fill = (label: string | RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  await screen.findByLabelText('Full name')
  fill('Full name', user.fullName)
  fill('Email address', user.email)
  fill(/Mobile number/, '9876543210')
  fill('Password', '  password  ')
  fill('Confirm password', '  password  ')
  await actions.click(screen.getByRole('checkbox'))
  const submit = screen.getByRole('button', { name: 'Create Account' })
  await actions.click(submit)
  await screen.findByText('This email is already registered.')
  fill('Email address', 'different@example.test')
  await actions.click(submit)
  await screen.findByText(/Account created. Sign in/)
})

test('system status remains available when authentication is offline', async () => {
  let unavailable = true
  api.mockImplementation(async url => {
    if (String(url).endsWith('/me')) throw new TypeError()
    if (String(url).endsWith('/database') && unavailable) return reply(503)
    return reply(200, { status: 'ok', message: 'Online', timestamp: new Date().toISOString() })
  })
  const actions = open('/system-status')
  await screen.findByText('GET /api/health')
  await screen.findByText(/Database health check failed/)
  unavailable = false
  await actions.click(screen.getByRole('button', { name: /Try again/ }))
  await screen.findByText('GET /api/health/database')
})

test('dashboard starts empty and limits navigation to current and earlier months', async () => {
  api.mockResolvedValueOnce(reply(200, success))
  const actions = open('/dashboard')
  const month = await screen.findByLabelText<HTMLInputElement>('Dashboard month')
  const next = screen.getByLabelText<HTMLButtonElement>('Next month')
  const current = month.value
  expect(current).toBe(month.max)
  expect(next.disabled).toBe(true)
  expect(await screen.findAllByText('₹0')).toHaveLength(4)
  screen.getByText('Requires income')
  screen.getByText('No transactions yet')
  screen.getByText('No cash flow yet')
  screen.getByText('No budget set')
  await actions.click(screen.getByLabelText('Previous month'))
  expect(month.value < current).toBe(true)
  await actions.click(next)
  expect(month.value).toBe(current)
  expect(next.disabled).toBe(true)
})

test('profile logout ends the authenticated session', async () => {
  api.mockResolvedValueOnce(reply(200, success)).mockResolvedValueOnce(reply(200, { status: 'success' }))
  const actions = open('/dashboard')
  await actions.click(await screen.findByLabelText('Profile for Test Member'))
  await actions.click(screen.getAllByRole('button', { name: 'Logout' }).at(-1)!)
  await screen.findByText('Welcome back')
})
