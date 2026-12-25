import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { AppRoutes } from '../src/AppRoutes'
import { transactionSchema, type Category } from '../src/validations/transaction'


afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test('an archived category is valid only for the original assignment', () => {
  const category: Category = { id: crypto.randomUUID(), type: 'INCOME', name: 'Pay', isArchived: true }
  const values = { type: 'INCOME', amount: '1', description: 'Payment', categoryId: category.id, transactionDate: '2024-01-01' }
  expect(transactionSchema([category]).safeParse(values).success).toBe(false)
  expect(transactionSchema([category], category.id).safeParse(values).success).toBe(true)
})

test('loading, retry, empty results and session change discard previous choices', async () => {
  const pending = Promise.withResolvers<Response>()
  const user = { id: crypto.randomUUID(), email: 'person@example.test', fullName: 'Test Member' }
  const category = { id: crypto.randomUUID(), name: 'Private choice', type: 'EXPENSE', icon: null, color: null, isArchived: false }
  const list = (categories: typeof category[]) => Response.json({ status: 'success', data: { categories } })
  const load = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(list([category])).mockResolvedValueOnce(list([]))
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => url.includes('/categories') ? load(options) :
    url.includes('/transactions') ? Response.json({ status: 'success', data: {
      month: new URL(url).searchParams.get('month'), transactions: [], pagination: { currentPage: 1, pageSize: 10, totalRecords: 0, totalPages: 0, hasPreviousPage: false, hasNextPage: false },
      currency: 'INR', totalIncome: '0.00', totalExpenses: '0.00', netCashFlow: '0.00', transactionCount: 0,
    } }) : Response.json({ status: 'success', data: { user } }))
  render(<MemoryRouter initialEntries={['/transactions']}><AppRoutes /></MemoryRouter>)
  fireEvent.click((await screen.findAllByText('Add Transaction'))[0])
  await screen.findByText(/Loading categories/)
  expect(load).toHaveBeenCalledWith(expect.objectContaining({ credentials: 'include', cache: 'no-store' }))
  expect(screen.getByText<HTMLButtonElement>('Save Transaction').disabled).toBe(true)
  pending.resolve(Response.json({}, { status: 500 }))
  const retry = await screen.findByText('Retry')
  expect(screen.getByText<HTMLButtonElement>('Save Transaction').disabled).toBe(true)
  fireEvent.click(retry)
  expect(await screen.findAllByText('Private choice')).toHaveLength(2)
  user.id = crypto.randomUUID()
  fireEvent.focus(window)
  await screen.findByText('No transactions recorded')
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(3))
  fireEvent.click(screen.getAllByText('Add Transaction')[0])
  await screen.findByText('No active categories')
  expect(screen.queryByText('Private choice')).toBeNull()
})
