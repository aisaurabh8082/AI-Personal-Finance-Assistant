import { StrictMode } from 'react'
import { act, within, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AppRoutes } from '../src/AppRoutes'
import { money, monthKey } from '../src/components/finance'
import type { DashboardData } from '../src/services/dashboard'

vi.mock('../src/components/FinanceCharts', () => ({
  CashBars: ({ data }: { data: DashboardData['cashFlow'] }) => <div>{data.map(item => item.month + '=' + item.income).join(',')}</div>,
  Donut: () => <div>Category chart</div>,
}))

const dashboard = vi.fn<(month: string, options: RequestInit) => Promise<Response>>()
const user = { id: crypto.randomUUID(), fullName: 'Test Person', email: 'test@example.test' }
const category = { id: crypto.randomUUID(), name: 'Rail', color: null, icon: null }
let account: typeof user | null
const failure = (status: number) => Response.json({ message: 'private details' }, { status })
function success(month: string, closingBalance = '-123456.78') {
  const cashFlow = Array.from({ length: 6 }, (_, i) => {
    const date = new Date(month + '-01')
    date.setUTCMonth(date.getUTCMonth() + i - 5)
    return { month: date.toISOString().slice(0, 7), income: '100.00', expenses: '125.25' }
  })
  return Response.json({ status: 'success', data: {
    month, budget: { month, alerts: [], totalExpenses: '125.25', currency: 'INR', overallBudget: null, categoryBudgets: [], categoryBudgetCount: 0, exceededCategoryBudgetCount: 0 }, cashFlow,
    summary: { totalBalance: '777.00', openingBalance: '-123431.53', closingBalance, monthlyIncome: '100.00', monthlyExpenses: '125.25', savingsRate: '-25.25', netSavings: '-25.25' },
    spendingBreakdown: [{ category, amount: '125.25', percentage: '100.00' }],
    recentTransactions: [{ id: crypto.randomUUID(), description: 'Ticket', category,
      transactionDate: month + '-01', type: 'EXPENSE', amount: '125.25' }],
  } })
}

beforeEach(() => {
  account = user
  dashboard.mockReset().mockImplementation(async month => success(month))
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.includes('/dashboard?')) {
      return dashboard(new URL(url, 'http://localhost').searchParams.get('month')!, options)
    }
    if (url.endsWith('/logout')) return Response.json({ status: 'success' })
    return account ? Response.json({ status: 'success', data: { user: account } }) : failure(401)
  })
  render(<StrictMode><MemoryRouter initialEntries={['/dashboard']}><AppRoutes /></MemoryRouter></StrictMode>)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test('one initial request, precise Indian currency, rates, charts and transactions', async () => {
  const month = monthKey(new Date())
  await screen.findByText('-₹1,23,456.78')
  expect(dashboard).toHaveBeenCalledTimes(1)
  expect(dashboard).toHaveBeenCalledWith(month, expect.objectContaining({ credentials: 'include', cache: 'no-store' }))
  screen.getByText('Current Balance')
  screen.getByText('Opening Balance -\u20b91,23,431.53')
  screen.getByText('Monthly Savings -\u20b925.25')
  expect(screen.queryByText('\u20b9777')).toBeNull()
  screen.getByText('-25.25%')
  screen.getByText('₹100')
  screen.getByText('100.00%')
  screen.getByText('Ticket')
  await screen.findByText('Category chart')
  screen.getByText(text => text.endsWith(month + '=100.00'))
  expect(money('9007199254740993.01')).toBe('₹9,00,71,99,25,47,40,993.01')
  expect(monthKey(new Date('2024-12-31T18:30:00Z'))).toBe('2025-01')
})

test('initial skeleton, cancellation, year transition and late response isolation', async () => {
  const first = Promise.withResolvers<Response>()
  const second = Promise.withResolvers<Response>()
  dashboard.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  await screen.findByLabelText('Loading dashboard')
  await waitFor(() => expect(dashboard).toHaveBeenCalledTimes(1))
  fireEvent.change(screen.getByLabelText('Dashboard month'), { target: { value: '2024-01' } })
  await waitFor(() => expect(dashboard).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getByLabelText('Previous month'))
  await screen.findByText('-₹1,23,456.78')
  screen.getByText('Closing Balance')
  expect(dashboard.mock.calls[2][0]).toBe('2023-12')
  expect(dashboard.mock.calls[0][1].signal?.aborted).toBe(true)
  expect(dashboard.mock.calls[1][1].signal?.aborted).toBe(true)
  await act(async () => {
    first.resolve(success(dashboard.mock.calls[0][0], '111.00'))
    second.resolve(success('2024-01', '112.00'))
  })
  screen.getByText('-₹1,23,456.78')
  screen.getByText(/Dec 2023|1 Dec 2023/)
})

test('network failure, retry and single-flight manual refresh', async () => {
  dashboard.mockRejectedValueOnce(new TypeError('private details'))
  await screen.findByText(/Check your connection/)
  expect(screen.queryByText('₹0')).toBeNull()
  fireEvent.click(screen.getByText('Retry'))
  await screen.findByText('Ticket')
  const pending = Promise.withResolvers<Response>()
  dashboard.mockReturnValueOnce(pending.promise)
  const button = screen.getByLabelText<HTMLButtonElement>('Refresh dashboard')
  fireEvent.click(button)
  fireEvent.click(button)
  expect(button.disabled).toBe(true)
  await waitFor(() => expect(dashboard).toHaveBeenCalledTimes(3))
  pending.resolve(success(dashboard.mock.calls[2][0], '999.00'))
  await screen.findByText('₹999')
})

test.each([[400, /Choose a valid/], [403, /do not have access/], [429, /Too many requests/],
  [500, /service is unavailable/], [200, /incomplete or invalid/]] as const)('safe error for %s', async (status, message) => {
  dashboard.mockResolvedValueOnce(failure(status))
  await screen.findByText(message)
  screen.getByText('Retry')
  expect(screen.queryByText(/private details/)).toBeNull()
  expect(dashboard).toHaveBeenCalledTimes(1)
})

test('401 verifies the session and redirects once after expiry', async () => {
  dashboard.mockImplementationOnce(async () => { account = null; return failure(401) })
  await screen.findByText('Welcome back')
  expect(dashboard).toHaveBeenCalledTimes(1)
})

test('account changes hide old balances immediately and logout clears the dashboard', async () => {
  await screen.findByText('-₹1,23,456.78')
  account = { ...user, id: crypto.randomUUID(), fullName: 'Other Person' }
  const pending = Promise.withResolvers<Response>()
  dashboard.mockReturnValueOnce(pending.promise)
  fireEvent.focus(window)
  await screen.findByText(/, Other!/)
  expect(screen.queryByText('Ticket')).toBeNull()
  await waitFor(() => expect(dashboard).toHaveBeenCalledTimes(2))
  pending.resolve(success(dashboard.mock.calls[1][0], '77.00'))
  await screen.findByText('₹77')
  fireEvent.click(screen.getByText('Logout'))
  await screen.findByText('Welcome back')
  expect(screen.queryByText('₹77')).toBeNull()
})

test('mismatched periods cannot be displayed under the selected month', async () => {
  dashboard.mockImplementationOnce(async month => {
    const body = await success(month).json()
    body.data.cashFlow[5].month = '2000-01'
    return Response.json(body)
  })
  await screen.findByText(/incomplete or invalid/)
  expect(screen.queryByText('Ticket')).toBeNull()
  fireEvent.click(screen.getByText('Retry'))
  await screen.findByText('Ticket')
  dashboard.mockImplementationOnce(async month => {
    const body = await success(month).json()
    body.data.recentTransactions[0].transactionDate = '2000-01-01'
    return Response.json(body)
  })
  fireEvent.click(screen.getByLabelText('Refresh dashboard'))
  await screen.findByText(/incomplete or invalid/)
  expect(screen.queryByText('Ticket')).toBeNull()
})

test('401 with a live session allows manual retry without an automatic fetch loop', async () => {
  dashboard.mockResolvedValueOnce(failure(401))
  await screen.findByText(/Could not confirm access/)
  expect(dashboard).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('Retry'))
  await screen.findByText('Ticket')
  expect(dashboard).toHaveBeenCalledTimes(2)
})

test('logout aborts a pending refresh and ignores late financial data', async () => {
  await screen.findByText('Ticket')
  const pending = Promise.withResolvers<Response>()
  dashboard.mockReturnValueOnce(pending.promise)
  fireEvent.click(screen.getByLabelText('Refresh dashboard'))
  await waitFor(() => expect(dashboard).toHaveBeenCalledTimes(2))
  const [month, options] = dashboard.mock.calls[1]
  fireEvent.click(screen.getByText('Logout'))
  await screen.findByText('Welcome back')
  expect(options.signal?.aborted).toBe(true)
  await act(async () => pending.resolve(success(month)))
  expect(screen.queryByText('Ticket')).toBeNull()
  expect(screen.queryByText('-₹1,23,456.78')).toBeNull()
})

test('dashboard uses server status, limits the preview to four and links to the selected month', async () => {
  dashboard.mockImplementationOnce(async month => {
    const body = await success(month).json()
    const row = { id: crypto.randomUUID(), amount: '100.00', spent: '125.25', remaining: '-25.25',
      status: 'EXCEEDED', utilization: '125.25' }
    body.data.budget.overallBudget = row
    body.data.budget.categoryBudgetCount = 5
    body.data.budget.categoryBudgets = Array.from({ length: 5 }, (_, i) => ({
      ...row, categoryId: crypto.randomUUID(), id: crypto.randomUUID(), categoryName: 'Limit ' + i,
      categoryIcon: null, categoryColor: null, isArchived: i === 4, status: i === 4 ? 'EXCEEDED' : 'ON_TRACK',
    }))
    return Response.json(body)
  })
  await screen.findByText('Limit 4 (archived)')
  const preview = within(screen.getByText('Budget overview').closest('section')!)
  expect(preview.getAllByRole('progressbar')).toHaveLength(5)
  expect(preview.queryByText('Limit 3')).toBeNull()
  preview.getByText(/Remaining -\u20b925.25/)
  fireEvent.change(screen.getByLabelText('Dashboard month'), { target: { value: '2023-02' } })
  const link = await screen.findByRole('link', { name: 'Set Budget' })
  expect(link.getAttribute('href')).toBe('/budgets?month=2023-02&set=1')
})

test('current goal overview recovers from unavailable data and reflects financial changes', async () => {
  await screen.findByText(/Goal progress unavailable/)
  const totals = { currency: 'INR', totalRecordedIncome: '100.00', totalRecordedExpenses: '80.00',
    totalRecordedSavings: '20.00', totalAllocatedSavings: '0.00', unallocatedSavings: '20.00',
    allocationShortfall: '0.00', totalTargetAmount: '0.00', totalRemainingAmount: '0.00', overallProgress: '0.00',
    totalGoals: 0, activeGoals: 0, completedGoals: 0, overdueGoals: 0, pausedGoals: 0, preview: [] }
  const next = (financialGoals: object) => dashboard.mockImplementationOnce(async month => {
    const response = await success(month).json()
    return Response.json({ ...response, data: { ...response.data, financialGoals } })
  })
  next(totals)
  fireEvent.click(screen.getByText('Retry goals'))
  await screen.findByText(/No financial goals yet/)
  const id = crypto.randomUUID()
  next({ ...totals, totalGoals: 1, activeGoals: 1, totalAllocatedSavings: '25.00', unallocatedSavings: '0.00',
    allocationShortfall: '5.00', totalRemainingAmount: '75.00', totalTargetAmount: '100.00', overallProgress: '25.00',
    preview: [{ id, name: 'Bike', targetDate: '2099-01-01', effectiveStatus: 'ACTIVE', priority: 'HIGH',
      targetAmount: '100.00', allocatedSavings: '25.00', progressPercentage: '25.00' }] })
  fireEvent(window, new Event('goals-changed'))
  expect((await screen.findByText('Bike')).getAttribute('href')).toBe('/goals?goal=' + id)
  expect(screen.getByText(/Allocation shortfall of/)).toBeTruthy()
  expect(screen.getByRole('progressbar', { name: 'Bike progress' }).getAttribute('value')).toBe('25')
})
