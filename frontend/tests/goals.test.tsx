import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { AppRoutes } from '../src/AppRoutes'
import { today } from '../src/validations/transaction'
import type { FinancialGoal } from '../src/types/goal.types'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); vi.useRealTimers() })
const createdAt = '2020-01-01T00:00:00.000Z'
const goal: FinancialGoal = {
  id: crypto.randomUUID(), name: 'Bike', category: 'VEHICLE', targetAmount: '100.00', allocatedSavings: '30.01',
  remainingAmount: '69.99', progressPercentage: '30.01', effectiveStatus: 'OVERDUE', targetDate: '2021-01-01',
  priority: 'HIGH', description: 'Test', monthsRemaining: 0, requiredMonthlySavings: null, lifecycleStatus: 'ACTIVE',
  createdAt, updatedAt: createdAt, archivedAt: null,
}
const summary = { currency: 'INR', totalTargetAmount: '100.00', totalAllocatedSavings: '30.01', totalRemainingAmount: '69.99',
  activeGoals: 0, pausedGoals: 0, completedGoals: 0, overdueGoals: 1, totalGoals: 1, overallProgress: '30.01',
  totalRecordedSavings: '50.01', totalRecordedIncome: '50.01', totalRecordedExpenses: '0.00',
  unallocatedSavings: '20.00', allocationShortfall: '0.00' }
const pagination = { currentPage: 1, totalPages: 2, totalRecords: 11, pageSize: 10, hasNextPage: true, hasPreviousPage: false }
const entry = { id: crypto.randomUUID(), goalId: goal.id, type: 'WITHDRAWAL', amount: '2.00',
  contributionDate: '2023-01-01', createdAt, notes: 'Released' }
const ok = (data: object) => Response.json({ status: 'success', data })
const fail = (status: number) => Response.json({ status: 'error', message: 'Cannot save', errors: { amount: ['Check amount'] } }, { status })
const click = (name: string) => fireEvent.click(screen.getAllByRole('button', { name })[0])
const dialog = () => within(screen.getByRole('dialog'))
const submit = (name: string) => fireEvent.click(dialog().getByRole('button', { name }))
const change = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

function setup(goals = [goal], guest = false) {
  const user = { id: crypto.randomUUID(), fullName: 'Member', email: 'm@example.test' }
  const auth = vi.fn(() => guest ? fail(401) : ok({ user }))
  const list = vi.fn((_url: URL, _signal: AbortSignal): Response | Promise<Response> => ok({ goals, pagination }))
  const totals = vi.fn((): Response | Promise<Response> => ok(summary))
  const write = vi.fn((_url: URL, _options: RequestInit): Response | Promise<Response> =>
    ok({ goal, contribution: { ...entry, type: 'CONTRIBUTION' }, withdrawal: entry, availableSavings: summary }))
  const history = vi.fn((_url: URL) => ok({ contributions: [entry], pagination }))
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    const url = new URL(path)
    const end = url.pathname.split('/').at(-1)
    if (end === 'me') return auth()
    if (end === 'notifications') return ok({ preferences: { soundEnabled: false, warningSoundEnabled: true,
      criticalSoundEnabled: true, toastEnabled: false, volume: 60 } })
    if (options.method !== 'GET') return write(url, options)
    if (end === 'goals') return list(url, options.signal as AbortSignal)
    if (end === 'summary') return totals()
    if (end === 'available-savings') return ok(summary)
    if (end === 'contributions') return history(url)
    return ok({ goal })
  })
  render(<MemoryRouter initialEntries={['/goals']}><AppRoutes /></MemoryRouter>)
  return { user, auth, list, totals, write, history }
}

test('protected route and expired session handling', async () => {
  setup([], true)
  expect(await screen.findByText(/Sign in to your Finance Assistant/)).toBeTruthy()
})

test('empty state, sidebar, keyboard validation and create failure then success', async () => {
  const { write } = setup([])
  expect(await screen.findByText('No financial goals yet')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Financial Goals' }).getAttribute('aria-current')).toBe('page')
  click('Create Goal')
  submit('Create Goal')
  expect(document.activeElement).toBe(screen.getByLabelText('Goal name'))
  fireEvent(screen.getByRole('dialog'), new Event('cancel'))
  click('Create Goal')
  change(/Goal name/, 'Bike')
  change(/Goal category/, 'VEHICLE')
  change(/Target amount/, '100.00')
  change(/Target date/, today())
  write.mockImplementationOnce(() => fail(400))
  submit('Create Goal')
  await screen.findByText(/Cannot save/)
  expect(screen.getByDisplayValue('Bike')).toBeTruthy()
  submit('Create Goal')
  await screen.findByText(/Bike saved/)
  expect(JSON.parse(String(write.mock.calls[1][1].body))).toMatchObject({ targetAmount: '100.00', priority: 'MEDIUM' })
})

test('summary, stale refresh, retry and transaction shortfall synchronization', async () => {
  const { totals } = setup()
  await screen.findByText('Available savings')
  expect(screen.getByText('Total allocated savings')).toBeTruthy()
  expect(screen.getByText('Overdue', { selector: 'b' })).toBeTruthy()
  totals.mockImplementationOnce(() => fail(500))
  fireEvent(window, new Event('transactions-changed'))
  await screen.findByText(/Showing earlier data/)
  totals.mockImplementationOnce(() => ok({ ...summary, allocationShortfall: '1.00', unallocatedSavings: '0.00' }))
  click('Retry')
  await screen.findByText(/Allocation shortfall/)
  expect(screen.getByRole('button', { name: 'Add Savings' }).hasAttribute('disabled')).toBe(true)
})

test('partial edit, validation, server conflict and archive confirmation', async () => {
  const { write } = setup()
  await screen.findByText('Bike')
  click('Edit')
  await screen.findByDisplayValue('Bike')
  change(/Target amount/, '30')
  submit('Edit Goal')
  expect(screen.getByText(/below allocated/)).toBeTruthy()
  change(/Target amount/, '100.00')
  change(/Description/, '')
  write.mockImplementationOnce(() => fail(409))
  submit('Edit Goal')
  await screen.findByText(/Cannot save/)
  submit('Edit Goal')
  await screen.findByText(/Bike saved/)
  expect(JSON.parse(String(write.mock.calls[1][1].body))).toEqual({ description: null })
  click('Delete')
  await screen.findByRole('checkbox', { name: 'Confirm archival' })
  submit('Delete Goal')
  expect(screen.getByText(/Confirm archival first/)).toBeTruthy()
  fireEvent.click(dialog().getByRole('checkbox'))
  submit('Delete Goal')
  await waitFor(() => expect(write.mock.calls.at(-1)?.[1].method).toBe('DELETE'))
})

test.each(['Add Savings','Withdraw'])('%s validates limits and retries the same locked intent', async action => {
  const { write } = setup()
  await screen.findByText('Available savings')
  await screen.findByText('Bike')
  click(action)
  const label = action === 'Withdraw' ? /Withdrawal amount/ : /Contribution amount/
  const title = action === 'Withdraw' ? 'Withdraw Savings' : action
  await screen.findByLabelText(label)
  change(label, '31')
  submit(title)
  expect(screen.getByText(/Cannot exceed/)).toBeTruthy()
  change(label, '10.01')
  write.mockImplementationOnce(() => fail(409))
  submit(title)
  await screen.findByText(/Check amount/)
  write.mockRejectedValueOnce(new Error('offline'))
  const form = screen.getByLabelText(label).closest('form')!
  fireEvent.submit(form)
  fireEvent.submit(form)
  await screen.findByText('Retry same request')
  expect(write).toHaveBeenCalledTimes(2)
  click('Retry same request')
  await screen.findByText(/Operation confirmed/)
  const [, first, retry] = write.mock.calls.map(([,opts]) => opts)
  expect(new Headers(first.headers).get('Idempotency-Key')).toBeTruthy()
  expect(retry.headers).toEqual(first.headers)
  expect(retry.body).toBe(first.body)
  expect(sessionStorage.length).toBe(0)
})

test('history filters, pagination and server-derived status actions', async () => {
  const { history, write, list } = setup()
  await screen.findByText('Bike')
  click('View Details')
  await screen.findByText('Released')
  change(/History type/, 'WITHDRAWAL')
  await waitFor(() => expect(history.mock.calls.at(-1)?.[0].searchParams.get('type')).toBe('WITHDRAWAL'))
  await screen.findByText('Released')
  submit('Next')
  await waitFor(() => expect(history.mock.calls.at(-1)?.[0].searchParams.get('page')).toBe('2'))
  submit('Close')
  list.mockImplementationOnce(() => ok({ goals: [{ ...goal, lifecycleStatus: 'PAUSED', effectiveStatus: 'PAUSED' }], pagination }))
  click('Pause')
  await screen.findByRole('button', { name: 'Pause Goal' })
  submit('Pause Goal')
  await screen.findByText('Resume')
  click('Resume')
  await screen.findByRole('button', { name: 'Resume Goal' })
  submit('Resume Goal')
  await waitFor(() => expect(write.mock.calls.at(-1)?.[0].pathname.endsWith('/resume')).toBe(true))
})

test('debounced search, paging, cancellation and account clearing', async () => {
  const { list, auth, user } = setup()
  await screen.findByText('Bike')
  click('Next')
  await waitFor(() => expect(list.mock.calls.at(-1)?.[0].searchParams.get('page')).toBe('2'))
  vi.useFakeTimers()
  change(/Search by/, 'bike')
  await act(() => vi.advanceTimersByTimeAsync(399))
  expect(list).toHaveBeenCalledTimes(2)
  await act(() => vi.advanceTimersByTimeAsync(1))
  await act(() => vi.advanceTimersByTimeAsync(2))
  vi.useRealTimers()
  expect(list.mock.calls.at(-1)?.[0].searchParams.get('search')).toBe('bike')
  const delayed = Promise.withResolvers<Response>()
  list.mockImplementationOnce(() => delayed.promise)
  change(/Filter priority/, 'HIGH')
  await waitFor(() => expect(list.mock.calls.at(-1)?.[0].searchParams.get('priority')).toBe('HIGH'))
  const signal = list.mock.calls.at(-1)![1]
  change(/Filter category/, 'TRAVEL')
  expect(signal.aborted).toBe(true)
  await screen.findByText('Bike')
  await act(async () => delayed.resolve(ok({ goals: [{ ...goal, name: 'Old result' }], pagination })))
  expect(screen.queryByText('Old result')).toBeNull()
  expect(screen.getByText('Bike')).toBeTruthy()
  sessionStorage.setItem('goal-pending:' + user.id, 'pending')
  auth.mockImplementation(() => fail(401))
  fireEvent(window, new Event('focus'))
  await screen.findByText(/Sign in to your Finance Assistant/)
  expect(sessionStorage.length).toBe(0)
})

test('archived cards are read only and completed cards allow withdrawals', async () => {
  setup([{ ...goal, lifecycleStatus: 'ARCHIVED', effectiveStatus: 'ARCHIVED' },
    { ...goal, id: crypto.randomUUID(), effectiveStatus: 'COMPLETED' }])
  const cards = await screen.findAllByRole('article')
  expect(within(cards[0]).getAllByRole('button')).toHaveLength(1)
  expect(within(cards[1]).getByText('Add Savings').hasAttribute('disabled')).toBe(true)
  expect(within(cards[1]).getByText('Withdraw')).toBeTruthy()
})

test('invalid stored retry cannot replace the page or issue a financial write', async () => {
  const { user, write } = setup()
  sessionStorage.setItem('goal-pending:' + user.id, JSON.stringify({ kind: 'Withdraw', id: goal.id }))
  await screen.findByText('Bike')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(write).not.toHaveBeenCalled()
})

test('a different signed-in account cannot see the previous goals during an outstanding read', async () => {
  const { auth, list, user } = setup()
  await screen.findByText('Bike')
  const delayed = Promise.withResolvers<void>()
  const other = { ...user, id: crypto.randomUUID(), fullName: 'Other Account' }
  // Focus may also start a refresh for the outgoing account. Each fetch needs its own response stream.
  list.mockImplementation(async () => {
    await delayed.promise
    return ok({ goals: [], pagination: { ...pagination, totalRecords: 0, totalPages: 0 } })
  })
  auth.mockImplementation(() => ok({ user: other }))
  fireEvent(window, new Event('focus'))
  await waitFor(() => expect(screen.queryByText('Bike')).toBeNull())
  await screen.findByRole('button', { name: 'Profile for Other Account' })
  await act(async () => delayed.resolve())
  await screen.findByText('No financial goals yet')
  expect(screen.queryByText('Bike')).toBeNull()
})
