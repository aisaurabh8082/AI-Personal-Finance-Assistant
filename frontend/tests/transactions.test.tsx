import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DeleteTransactionDialog, EditTransactionModal } from '../src/components/TransactionDialogs'
import { today, transactionSchema, type Category, type Transaction } from '../src/validations/transaction'


vi.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ verifySession: vi.fn() }) }))

const categories: Category[] = [
  { id: 'food', name: 'Groceries', type: 'EXPENSE' },
  { id: 'pay', name: 'Salary', type: 'INCOME' },
]
const transaction: Transaction = {
  id: 'example', description: 'Weekly shop', amount: '100.15', category: { ...categories[0], icon: null, color: null, isArchived: false },
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  categoryId: 'food', type: 'EXPENSE', transactionDate: '2024-01-01', notes: 'Fruit',
}
const schema = transactionSchema(categories)
afterEach(cleanup)

test('validates decimal strings, required fields, category type and Kolkata dates', () => {
  expect(today(new Date('2024-01-01T18:30Z'))).toBe('2024-01-02')
  for (const amount of ['0.01', '999999999999.99', '1.20'])
    expect(schema.parse({ ...transaction, amount }).amount).toBe(amount)
  for (const amount of ['', '-1', '0.00', '1e3', '1.001', '1000000000000'])
    expect(schema.safeParse({ ...transaction, amount }).success).toBe(false)
  for (const fields of [{ description: ' ' }, { categoryId: '' }, { categoryId: 'pay' }, { type: 'other' },
    { transactionDate: '0000-01-01' }, { transactionDate: '' }, { transactionDate: '9999-12-31' }, { notes: 'a'.repeat(501) }, { description: 'a'.repeat(151) }])
    expect(schema.safeParse({ ...transaction, ...fields }).success).toBe(false)
})

test('edit prepopulates, resets category and validates on blur', async () => {
  const user = userEvent.setup()
  render(<EditTransactionModal categories={categories} transaction={transaction} onResult={vi.fn()} close={vi.fn()} />)
  for (const value of ['Weekly shop', '100.15', 'Fruit', 'Groceries', '2024-01-01']) screen.getByDisplayValue(value)
  await user.click(screen.getByLabelText('Income'))
  const select = screen.getByRole<HTMLSelectElement>('combobox')
  expect(select.value).toBe('')
  await user.selectOptions(select, 'pay')
  await user.click(screen.getByLabelText('Expense'))
  expect(select.value).toBe('')
  await user.clear(screen.getByDisplayValue('Weekly shop'))
  await user.tab()
  await screen.findByText('Enter a description.')
  expect(screen.getByText<HTMLButtonElement>('Update Transaction').disabled).toBe(false)
})

test('delete warns and cancellation closes without confirmation', async () => {
  const close = vi.fn()
  render(<DeleteTransactionDialog transaction={transaction} onResult={vi.fn()} close={close} />)
  screen.getByText(/Weekly shop · ₹100.15/)
  screen.getByText(/cannot be undone/)
  expect(screen.getByText<HTMLButtonElement>('Delete').disabled).toBe(false)
  await userEvent.click(screen.getByText('Cancel'))
  expect(close).toHaveBeenCalledOnce()
})
