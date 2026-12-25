import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, fireEvent, within, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { AppRoutes } from '../src/AppRoutes'
import { monthKey } from '../src/components/finance'
import { budgetSchema } from '../src/validations/budget'
import type { BudgetOverview } from '../src/services/budget.service'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const current = monthKey(new Date())
const user = { id: crypto.randomUUID(), fullName: 'Test Member', email: 'member@example.test' }
const category = { id: crypto.randomUUID(), type: 'EXPENSE', name: 'Transport', icon: 'car', color: '#135579', isArchived: false }
const overall = { id: crypto.randomUUID(), status: 'APPROACHING_LIMIT' as const, amount: '10000.00', spent: '9999.99', remaining: '0.01', utilization: '100.00' }
const item = { id: crypto.randomUUID(), categoryId: category.id, categoryIcon: null, categoryColor: null,
  categoryName: 'Transport', isArchived: true, status: 'EXCEEDED' as const, amount: '100.00', spent: '130.05', remaining: '-30.05', utilization: '130.05' }
const empty = (month = current): BudgetOverview => ({ month, alerts: [], currency: 'INR', totalExpenses: '30.05',
  overallBudget: null, categoryBudgets: [], categoryBudgetCount: 0, exceededCategoryBudgetCount: 0 })
const full = (month = current) => ({ ...empty(month), totalExpenses: '9999.99', overallBudget: overall,
  categoryBudgets: [item], categoryBudgetCount: 1, exceededCategoryBudgetCount: 1 })
const ok = (data: object) => Response.json({ status: 'success', data })
const fail = (status: number) => Response.json({ status: 'error', errors: { amount: ['Invalid limit'] } }, { status })
const change = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })
const dialog = () => within(screen.getByRole('dialog'))
const click = (text: string) => fireEvent.click(dialog().getByText(text))
const choose = (month: string) => change(screen.getByLabelText('Budget month'), month)
function setup(initial: BudgetOverview = empty(), path = '/budgets') {
  const read = vi.fn((month: string, _options: RequestInit): Response | Promise<Response> => ok({ ...initial, month }))
  const write = vi.fn()
  const auth = vi.fn(() => ok({ user }))
  const categories = vi.fn((): Response | Promise<Response> => ok({ categories: [category, { ...category, type: 'INCOME', name: 'Salary' },
    { ...category, name: 'Archived', isArchived: true }] }))
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    const { pathname, searchParams } = new URL(url)
    if (pathname.endsWith('/notifications')) return ok({ preferences: { soundEnabled: false, warningSoundEnabled: true, criticalSoundEnabled: true, toastEnabled: false, volume: 60 } })
    if (pathname.endsWith('/me')) return auth()
    if (pathname === '/api/categories') return categories()
    if (options.method === 'GET') return read(searchParams.get('month')!, options)
    return write(options.method, pathname, JSON.parse(String(options.body)))
  })
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>)
  return { read, write, auth, categories }
}

test('initial skeleton, failure, retry, real empty state and transaction invalidation', async () => {
  const { read } = setup()
  const pending = Promise.withResolvers<Response>()
  read.mockImplementationOnce(() => pending.promise)
  await screen.findByLabelText('Loading budgets')
  pending.resolve(fail(500))
  fireEvent.click(await screen.findByText('Retry'))
  await screen.findByText('No monthly budget set')
  screen.getByText('Not set')
  screen.getByText('\u20b930.05')
  expect(read).toHaveBeenCalledWith(current, expect.objectContaining({ credentials: 'include', cache: 'no-store' }))
  expect(screen.getByRole('link', { name: 'Budgets' }).getAttribute('aria-current')).toBe('page')
  choose('2099-01')
  expect(screen.getByLabelText<HTMLInputElement>('Budget month').value).toBe(current)
  read.mockReturnValueOnce(ok(full()))
  fireEvent(window, new Event('transactions-changed'))
  await screen.findByText('Approaching limit')
  const card = within(screen.getByRole('article'))
  card.getByText('Transport (archived)')
  card.getByText('-\u20b930.05')
  card.getByText('130.05% used')
  expect(card.getByRole<HTMLProgressElement>('progressbar').value).toBe(100)
})

test('rapid month changes abort obsolete requests and discard stale results', async () => {
  const { read } = setup(full())
  await screen.findByText('Transport (archived)')
  const late = Promise.withResolvers<Response>()
  read.mockImplementation(m => m === '2023-01' ? late.promise : ok(empty(m)))
  choose('2023-01')
  expect(screen.queryByText('Transport (archived)')).toBeNull()
  await waitFor(() => expect(read).toHaveBeenCalledWith('2023-01', expect.anything()))
  choose('2023-02')
  await screen.findByText('No monthly budget set')
  expect(read.mock.calls.find(([m]) => m === '2023-01')?.[1].signal?.aborted).toBe(true)
  await act(async () => late.resolve(ok(full('2023-01'))))
  expect(screen.queryByText('Transport (archived)')).toBeNull()
})

test('strict amount and month validation preserves decimal strings', () => {
  const schema = budgetSchema('2024-12', [])
  const values = { month: '2024-12', type: 'overall', categoryId: '', amount: '999999999999.90' }
  expect(schema.parse(values)).toEqual(values)
  for (const amount of ['', '0.00', '-1', '1.', '1.001', '1e3', '1234567890123', ' 1'])
    expect(schema.safeParse({ ...values, amount }).success).toBe(false)
  for (const month of ['2025-01', '2024-13', '0000-01'])
    expect(schema.safeParse({ ...values, month }).success).toBe(false)
})

test('monthly create keeps errors and values, locks pending writes and distinguishes failed refresh', async () => {
  const { read, write } = setup()
  await screen.findByText('No monthly budget set')
  fireEvent.click(screen.getByText('Set Budget'))
  const amount = dialog().getByLabelText(/Budget amount/)
  change(amount, '0')
  click('Save Budget')
  await screen.findByText(/greater than zero/)
  change(amount, '111.10')
  write.mockReturnValueOnce(fail(400))
  click('Save Budget')
  await screen.findByText('Invalid limit')
  dialog().getByDisplayValue('111.10')
  const pending = Promise.withResolvers<Response>()
  write.mockReturnValueOnce(pending.promise)
  click('Save Budget')
  const saving = await screen.findByText<HTMLButtonElement>('Saving...')
  expect(saving.disabled).toBe(true)
  fireEvent.submit(saving.closest('form')!)
  expect(write).toHaveBeenCalledTimes(2)
  expect(write).toHaveBeenCalledWith('POST', '/api/budgets/monthly', { month: current, amount: '111.10' })
  read.mockReturnValueOnce(fail(500))
  pending.resolve(ok({ budget: { id: overall.id, month: current, amount: '111.10' } }))
  await screen.findByText(/Change saved, but refresh failed/)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('category retry, switching type, duplicate availability by month and different month creation', async () => {
  const { read, write, categories } = setup(full())
  categories.mockReturnValueOnce(fail(500))
  await screen.findByText('Transport (archived)')
  fireEvent.click(screen.getByText('Set Budget'))
  fireEvent.click(await screen.findByText('Retry'))
  expect((await screen.findByText<HTMLOptionElement>('Transport (budget set)')).disabled).toBe(true)
  expect(dialog().queryByText('Salary')).toBeNull()
  expect(dialog().queryByText('Archived')).toBeNull()
  const type = dialog().getByLabelText('Budget type')
  change(type, 'overall')
  dialog().getByText(/Use Edit Budget/)
  change(type, 'category')
  read.mockReturnValueOnce(ok(empty('2023-01')))
  change(dialog().getByLabelText('Month'), '2023-01')
  await dialog().findByText('Transport')
  change(dialog().getByLabelText('Expense category'), category.id)
  change(type, 'overall')
  change(type, 'category')
  expect(dialog().getByLabelText<HTMLSelectElement>('Expense category').value).toBe('')
  change(dialog().getByLabelText('Expense category'), category.id)
  change(dialog().getByLabelText(/Budget amount/), '55.50')
  const payload = { amount: '55.50', month: '2023-01', categoryId: category.id }
  write.mockReturnValueOnce(ok({ budget: { id: item.id, ...payload } }))
  click('Save Budget')
  await screen.findByText('Budget created for 2023-01.')
  expect(write).toHaveBeenCalledWith('POST', '/api/budgets/categories', payload)
  expect(screen.getByLabelText<HTMLInputElement>('Budget month').value).toBe(current)
  screen.getByText('Transport (archived)')
})

test.each(['monthly', 'categories'])('edit and delete %s with immutable identity', async kind => {
  const { write, read } = setup(full())
  await screen.findByText('Transport (archived)')
  const index = kind === 'monthly' ? 0 : 1
  const row = index ? item : overall
  const path = '/api/budgets/' + kind + '/' + row.id
  fireEvent.click(screen.getAllByText('Edit Budget')[index])
  expect(dialog().queryByRole('combobox')).toBeNull()
  change(dialog().getByDisplayValue(row.amount), '50.05')
  write.mockReturnValueOnce(ok({ budget: { ...row, month: current, amount: '50.05' } }))
  click('Update Budget')
  await screen.findByText(/Budget updated/)
  expect(write).toHaveBeenCalledWith('PATCH', path, { amount: '50.05' })
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getAllByText('Delete Budget')[index])
  dialog().getByText(/does not delete/)
  write.mockReturnValueOnce(new Response(null, { status: 204 }))
  click('Confirm deletion')
  await screen.findByText(/Budget deleted/)
  expect(write).toHaveBeenCalledWith('DELETE', path, {})
})

test.each([409, 503, 403])('write failure %i preserves form and reconciles conflicts or uncertain results', async code => {
  const { write, read } = setup()
  await screen.findByText('No monthly budget set')
  fireEvent.click(screen.getByText('Set Budget'))
  change(dialog().getByLabelText(/Budget amount/), '42')
  write.mockReturnValueOnce(fail(code))
  click('Save Budget')
  await screen.findByText(code === 409 ? /already exists/ : code === 403 ? /Access denied/ : /Change unconfirmed/)
  dialog().getByDisplayValue('42')
  await waitFor(() => expect(read).toHaveBeenCalledTimes(code === 403 ? 1 : 2))
  if (code === 503) expect(dialog().getByText<HTMLButtonElement>('Save Budget').disabled).toBe(true)
})

test('a new authenticated account and subsequent expiration discard financial state', async () => {
  const { auth, read } = setup(full())
  await screen.findByText('Transport (archived)')
  auth.mockReturnValueOnce(ok({ user: { ...user, id: crypto.randomUUID() } }))
  read.mockReturnValueOnce(ok(empty()))
  fireEvent.focus(window)
  await screen.findByText('No monthly budget set')
  expect(screen.queryByText('Transport (archived)')).toBeNull()
  auth.mockReturnValueOnce(fail(401))
  read.mockReturnValueOnce(fail(401))
  fireEvent.click(screen.getByLabelText('Refresh budgets'))
  await screen.findByRole('button', { name: 'Sign In' })
  expect(screen.queryByText('No monthly budget set')).toBeNull()
})

function alerted(): BudgetOverview {
  return { ...full(), alerts: [
    { ...overall, id: 'warning', budgetId: overall.id, month: current, budgetType: 'MONTHLY_BUDGET',
      severity: 'WARNING', title: 'Monthly warning', message: 'Almost there' },
    { ...item, id: 'critical', budgetId: item.id, month: current, budgetType: 'CATEGORY_BUDGET',
      severity: 'CRITICAL', title: 'Transport exceeded', message: 'Above limit', exceededAmount: '30.05' },
  ] }
}

test('bell shares current data, orders alerts and follows keyboard and outside dismissal', async () => {
  const { read } = setup(alerted())
  const bell = await screen.findByLabelText('Current budget alerts, 2 active')
  expect(read).toHaveBeenCalledTimes(1)
  fireEvent.click(bell)
  const menu = within(document.querySelector<HTMLElement>('.budget-dropdown')!)
  expect(menu.getAllByRole('link')[0].textContent).toContain('Critical')
  menu.getByText(/30.05 over/)
  fireEvent.keyDown(menu.getByText('Monthly warning'), { key: 'Escape' })
  expect(document.activeElement).toBe(bell)
  fireEvent.click(bell)
  fireEvent.pointerDown(document.body)
  expect(bell.getAttribute('aria-expanded')).toBe('false')
  read.mockReturnValueOnce(ok(empty()))
  fireEvent(window, new CustomEvent('budget-changed', { detail: current }))
  await screen.findByText('No monthly budget set')
  expect(screen.queryByText('Transport exceeded')).toBeNull()
  expect(screen.getByLabelText('Current budget alerts').textContent).toBe('')
})

test('historical alerts stay separate from current bell errors, retry and navigation', async () => {
  const { read } = setup()
  await screen.findByText('No monthly budget set')
  read.mockImplementation(m => m === current ? fail(403) : ok(empty(m)))
  choose('2023-01')
  fireEvent.click(screen.getByLabelText('Current budget alerts'))
  const menu = within(document.querySelector<HTMLElement>('.budget-dropdown')!)
  await menu.findByText(/Access denied/)
  expect(menu.queryByText(/on track/)).toBeNull()
  read.mockImplementation(() => ok(alerted()))
  fireEvent.click(menu.getByText('Retry'))
  fireEvent.click(await menu.findByText('Transport exceeded'))
  await waitFor(() => expect(document.activeElement?.id).toBe('budget-' + item.id))
  expect(screen.getByLabelText<HTMLInputElement>('Budget month').value).toBe(current)
})

test('account switch clears alerts and transaction invalidation removes resolved alerts', async () => {
  const { auth, read } = setup(alerted())
  await screen.findByText('Transport exceeded')
  read.mockReturnValueOnce(ok(empty()))
  fireEvent(window, new Event('transactions-changed'))
  await screen.findByText('No monthly budget set')
  fireEvent(window, new Event('transactions-changed'))
  await screen.findByText('Transport exceeded')
  auth.mockReturnValueOnce(ok({ user: { ...user, id: crypto.randomUUID() } }))
  read.mockReturnValueOnce(ok(empty()))
  fireEvent.focus(window)
  await screen.findByText('No monthly budget set')
  expect(screen.queryByText('Transport exceeded')).toBeNull()
})

test('dashboard set shortcut preserves the failed form when a concurrent insert wins', async () => {
  const { read, write } = setup(empty(), '/budgets?month=' + current + '&set=1')
  await screen.findByText('No monthly budget set')
  change(await screen.findByLabelText(/Budget amount/), '777.11')
  write.mockReturnValueOnce(fail(409))
  read.mockReturnValueOnce(ok(full()))
  click('Save Budget')
  await screen.findByText('Transport (archived)')
  dialog().getByDisplayValue('777.11')
  dialog().getByText(/already exists/)
  click('Cancel')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('historical form shares the current-month overview with the notification bell', async () => {
  const { read } = setup(empty(), '/budgets?month=2023-12')
  read.mockImplementation(m => ok(m === current ? full() : empty(m)))
  await screen.findByText('No monthly budget set')
  fireEvent.click(screen.getByText('Set Budget'))
  change(dialog().getByLabelText('Month'), current)
  await dialog().findByText(/Use Edit Budget/)
  expect(read.mock.calls.filter(([month]) => month === current)).toHaveLength(1)
})

test('notification loading, failed network and empty alert recovery never imply false success', async () => {
  const { read } = setup()
  const pending = Promise.withResolvers<Response>()
  read.mockImplementationOnce(() => pending.promise)
  fireEvent.click(await screen.findByLabelText('Current budget alerts'))
  await screen.findByText('Loading alerts...')
  pending.reject(Error('offline'))
  const menu = within(document.querySelector<HTMLElement>('.budget-dropdown')!)
  await menu.findByText(/Could not connect/)
  expect(screen.queryByText('Not set')).toBeNull()
  expect(screen.queryByText(/on track/i)).toBeNull()
  fireEvent.click(menu.getByText('Retry'))
  await menu.findByText(/Set a budget to receive/)
  await screen.findByText('No monthly budget set')
})

test('category selector handles failure, retry, loading and empty expense choices', async () => {
  const { categories } = setup()
  const pending = Promise.withResolvers<Response>()
  categories.mockImplementationOnce(() => pending.promise).mockReturnValueOnce(ok({ categories: [] }))
  await screen.findByText('No monthly budget set')
  fireEvent.click(screen.getByText('Set Budget'))
  change(dialog().getByLabelText('Budget type'), 'category')
  dialog().getByText('Loading categories...')
  pending.resolve(fail(500))
  fireEvent.click(await dialog().findByText('Retry'))
  await dialog().findByText(/No active expense categories/)
  expect(dialog().getByText<HTMLButtonElement>('Save Budget').disabled).toBe(true)
})
