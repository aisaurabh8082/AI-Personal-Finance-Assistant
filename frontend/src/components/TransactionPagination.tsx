import { maxPage, pageSizes, type FilterState } from '../hooks/useTransactionFilters'
import type { Pagination } from '../services/transaction.service'

export function TransactionPagination({ data, change }: { data: Pagination, change: FilterState['change'] }) {
  const { currentPage: page, pageSize: limit, totalRecords: total, totalPages } = data
  const last = Math.min(totalPages, maxPage(limit))
  const first = Math.max(1, Math.min(page - 2, last - 4))
  const numbers = Array.from({ length: Math.min(5, last) }, (_, i) => first + i)
  return <nav className="tx-pages" aria-label="Transaction pages">
    <span>Showing {total ? (page - 1) * limit + 1 : 0} to {Math.min(page * limit, total)} of {total} {total === 1 ? 'transaction' : 'transactions'}</span>
    <label>Records per page <select value={limit} onChange={e =>
      change({ limit: pageSizes.find(n => String(n) === e.target.value) ?? 10 })}>
      {pageSizes.map(n => <option key={n}>{n}</option>)}
    </select></label>
    <div>
      <button disabled={!data.hasPreviousPage} onClick={() => change({ page: page - 1 })}>Previous</button>
      {numbers.map(n => <button key={n} aria-label={'Page ' + n} aria-current={page === n ? 'page' : undefined}
        onClick={() => change({ page: n })}>{n}</button>)}
      <button disabled={!data.hasNextPage || page >= last} onClick={() => change({ page: page + 1 })}>Next</button>
    </div>
    {last < totalPages && <p>Narrow the filters to reach results beyond page {last}.</p>}
  </nav>
}
