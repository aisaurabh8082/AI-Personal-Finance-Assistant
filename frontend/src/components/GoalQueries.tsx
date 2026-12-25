import { useCallback, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import { getContributionHistory } from '../services/goal.service'
import { useGoalQuery } from '../hooks/useGoals'
import type { HistoryFilters } from '../types/goal.types'
import { money } from './finance'
import type { Pagination } from '../services/transaction.service'
import { maxPage, pageSizes } from '../hooks/useTransactionFilters'

export function QueryState({ query }: { query: ReturnType<typeof useGoalQuery> }) {
  if (query.error) return <div role="alert">{query.error} {query.data ? 'Showing earlier data.' : ''}
    <button type="button" onClick={query.retry}>Retry</button></div>
  if (!query.pending) return null
  return query.data ? <span role="status">Refreshing…</span>
    : <div className="panel goal-loading" role="status">Loading…</div>
}

export function Pages({ data, change, label }: { data: Pagination, label: string,
  change: (patch: { page: number, limit?: number }) => void }) {
  const { currentPage, pageSize, totalRecords, totalPages } = data
  return <nav className="tx-pages" aria-label={label}>
    <span>{totalRecords} records · Page {currentPage} of {Math.max(totalPages, 1)}</span>
    <label>Records per page <select value={pageSize} onChange={event => change({ page: 1, limit: Number(event.target.value) })}>
      {pageSizes.map(size => <option key={size}>{size}</option>)}
    </select></label>
    <div>
      <button disabled={!data.hasPreviousPage} onClick={() => change({ page: currentPage - 1 })}>Previous</button>
      <button disabled={!data.hasNextPage || currentPage >= maxPage(pageSize)} onClick={() => change({ page: currentPage + 1 })}>Next</button>
    </div>
  </nav>
}

export function History({ id }: { id: string }) {
  const [filters, set] = useState<HistoryFilters>({ page: 1, limit: 10, type: '', sortOrder: 'desc', startDate: '', endDate: '' })
  const query = useGoalQuery(useCallback((signal: AbortSignal) => getContributionHistory(id, filters, signal), [id, filters]))
  const field = (key: keyof HistoryFilters) => ({ value: filters[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => set({ ...filters, page: 1, [key]: e.target.value }) })
  return <section>
    <h3>Contribution history</h3>
    <div className="goal-filters tx-form">
      <select aria-label="History type" {...field('type')}><option value="">All entries</option>
        <option value="CONTRIBUTION">Contribution</option><option value="WITHDRAWAL">Withdrawal</option></select>
      <select aria-label="History order" {...field('sortOrder')}><option value="desc">Newest first</option><option value="asc">Oldest first</option></select>
      <label>From<input type="date" {...field('startDate')} /></label>
      <label>Through<input type="date" {...field('endDate')} /></label>
    </div>
    <QueryState query={query} />
    {query.data && <>
      {query.data.contributions.length ? <table className="goal-history">
        <thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Notes</th></tr></thead>
        <tbody>{query.data.contributions.map(row => {
          const deposit = row.type === 'CONTRIBUTION'
          return <tr key={row.id}>
            <td><time title={'Recorded ' + row.createdAt}>{row.contributionDate}</time></td>
            <td>{deposit ? <><ArrowDownLeft />Contribution</> : <><ArrowUpRight />Withdrawal</>}</td>
            <td className={deposit ? 'goal-credit' : 'tx-danger'}>{deposit ? '+' : '−'}{money(row.amount)}</td>
            <td>{row.notes}</td>
          </tr>
        })}</tbody></table> : <p>No entries for this selection.</p>}
      <Pages label="History pages" data={query.data.pagination} change={patch => set({ ...filters, ...patch })} />
    </>}
  </section>
}
