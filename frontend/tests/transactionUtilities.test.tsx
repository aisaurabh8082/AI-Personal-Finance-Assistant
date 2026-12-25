import { act, renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { useDebounce } from '../src/hooks/useDebounce'
import { money, monthKey } from '../src/components/finance'
import { amountError, validRange } from '../src/hooks/useTransactionFilters'
import { transactionParams } from '../src/services/transaction.service'
import { today } from '../src/validations/transaction'

test('only the latest input settles after 400 ms and unmount cancels the timer', () => {
  vi.useFakeTimers()
  try {
    const hook = renderHook(text => useDebounce(text), { initialProps: '' })
    hook.rerender('rail')
    act(() => vi.advanceTimersByTime(399))
    hook.rerender('rail pass')
    act(() => vi.advanceTimersByTime(399))
    expect(hook.result.current).toBe('')
    act(() => vi.advanceTimersByTime(1))
    expect(hook.result.current).toBe('rail pass')
    hook.rerender('other')
    hook.unmount()
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

test('Indian currency grouping and date-only formatting survive calendar rollover', () => {
  expect(money('999999999999.99')).toBe('₹9,99,99,99,99,999.99')
  expect(money('-112400.50')).toBe('-₹1,12,400.5')
  const midnight = new Date('2024-02-29T18:30:00Z')
  expect(today(midnight)).toBe('2024-03-01')
  expect(monthKey(midnight)).toBe('2024-03')
  expect(validRange('2023-12-31', '2024-02-29')).toBe(true)
  expect(validRange('2023-02-29', '2024-02-29')).toBe(false)
})

test('query encoding preserves literal text, zero and paise without empty keys', () => {
  const params = transactionParams({ period: { startDate: '2024-02-01', endDate: '2024-02-29' },
    type: '', categoryId: '', minAmount: '0', maxAmount: '999999999999.99', search: '5%_ + &',
    sortBy: 'amount', sortOrder: 'asc', page: 2, limit: 50 })
  expect(Object.fromEntries(new URLSearchParams(params))).toEqual({
    startDate: '2024-02-01', endDate: '2024-02-29', minAmount: '0', maxAmount: '999999999999.99',
    search: '5%_ + &', sortBy: 'amount', sortOrder: 'asc', page: '2', limit: '50',
  })
  for (const maxAmount of ['-1', '1e3', '0.001', '1000000000000'])
    expect(amountError({ minAmount: '', maxAmount })).toBeTruthy()
})
