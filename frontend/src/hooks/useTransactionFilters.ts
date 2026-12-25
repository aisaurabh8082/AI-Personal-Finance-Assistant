import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { z } from 'zod'
import { today, type Category } from '../validations/transaction'
import { useDebounce } from './useDebounce'

export const pageSizes = [10, 25, 50] as const
export const maxPage = (limit: number) => Math.floor(100000 / limit) + 1
export type Period = { month: string } | { startDate: string, endDate: string }
export type Amounts = { minAmount: string, maxAmount: string }
export type Filters = {
  period: Period
  type: '' | 'INCOME' | 'EXPENSE'
  categoryId: string
  sortBy: 'amount' | 'transactionDate'
  sortOrder: 'asc' | 'desc'
  page: number
  limit: typeof pageSizes[number]
}
export type TransactionQuery = Filters & Amounts & { search: string }

const empty = { minAmount: '', maxAmount: '' }
const validDate = z.iso.date().refine(s => s >= '0001-01-01' && s <= today())
export function validRange(start: string, end: string) {
  return validDate.safeParse(start).success && validDate.safeParse(end).success && start <= end
}
export function amountError({ minAmount, maxAmount }: Amounts) {
  if ([minAmount, maxAmount].some(s => s && !/^0*\d{1,12}(?:\.\d{1,2})?$/.test(s)))
    return 'Use nonnegative amounts with up to 12 whole digits and two decimal places.'
  function paise(value: string) {
    const [whole, fraction = ''] = value.split('.')
    return BigInt(whole + fraction.padEnd(2, '0'))
  }
  if (minAmount && maxAmount && paise(minAmount) > paise(maxAmount)) return 'Minimum amount cannot exceed maximum.'
}

function restore(params: URLSearchParams, current: string): Filters {
  const read = (name: string) => params.getAll(name).length === 1 ? params.get(name)! : ''
  const month = read('month')
  const startDate = read('startDate')
  const endDate = read('endDate')
  const period = !month && validRange(startDate, endDate) ? { startDate, endDate }
    : { month: /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= current ? month : current }
  const limit = pageSizes.find(n => String(n) === read('limit')) ?? 10
  const page = /^[1-9]\d{0,4}$/.test(read('page')) ? Number(read('page')) : 1
  const type = read('type')
  return {
    period, limit, page: page <= maxPage(limit) ? page : 1,
    type: type === 'INCOME' || type === 'EXPENSE' ? type : '',
    categoryId: z.uuid().safeParse(read('categoryId')).data?.toLowerCase() ?? '',
    sortBy: read('sortBy') === 'amount' ? 'amount' : 'transactionDate',
    sortOrder: read('sortOrder') === 'asc' ? 'asc' : 'desc',
  }
}

// Explicit allowlist keeps private search and amount fields out of browser history.
function address(f: Filters) {
  const params = new URLSearchParams(f.period)
  if (f.type) params.set('type', f.type)
  if (f.categoryId) params.set('categoryId', f.categoryId)
  if (f.sortBy !== 'transactionDate') params.set('sortBy', f.sortBy)
  if (f.sortOrder !== 'desc') params.set('sortOrder', f.sortOrder)
  if (f.page !== 1) params.set('page', String(f.page))
  if (f.limit !== 10) params.set('limit', String(f.limit))
  return params.toString()
}

export function useTransactionFilters(current: string, categories: Category[], ready: boolean) {
  const [params, navigate] = useSearchParams()
  const [search, setSearch] = useState('')
  const [amounts, setAmounts] = useState(empty)
  const settled = useDebounce(search.trim())
  const filters = restore(params, current)
  const compatible = (id: string, type: Filters['type']) =>
    categories.some(c => c.id === id && (!type || c.type === type))
  if (ready && filters.categoryId && !compatible(filters.categoryId, filters.type)) {
    filters.categoryId = ''
    filters.page = 1
  }
  const canonical = address(filters)
  const raw = params.toString()
  useEffect(() => {
    if (raw !== canonical) navigate('?' + canonical, { replace: true })
  }, [raw, canonical, navigate])

  function change(patch: Partial<Filters>, replace = false) {
    const next = { ...filters, page: 1, ...patch }
    if (next.categoryId && ready && !compatible(next.categoryId, next.type)) next.categoryId = ''
    const value = address(next)
    if (value !== canonical) navigate('?' + value, { replace })
  }
  function clear() {
    setSearch('')
    setAmounts(empty)
    change(restore(new URLSearchParams(), current))
  }
  const debouncing = !!search.trim() && search.trim() !== settled
  const query: TransactionQuery = { ...filters, ...amounts, search: search.trim() }
  return {
    filters, query, search, amounts, change, clear, debouncing,
    waitingForCategory: !!filters.categoryId && !ready,
    searchFor: (text: string) => { setSearch(text.slice(0, 150)); change({}, true) },
    apply: (period: Period, values: Amounts) => { setAmounts(values); change({ period }) },
    filtered: !!(query.search || filters.type || filters.categoryId || amounts.minAmount || amounts.maxAmount ||
      !('month' in filters.period) || filters.period.month !== current),
  }
}
export type FilterState = ReturnType<typeof useTransactionFilters>
