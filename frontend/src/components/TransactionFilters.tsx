import { useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { amountError, validRange, type FilterState } from '../hooks/useTransactionFilters'
import { today, type Category } from '../validations/transaction'

function Advanced({ state, close }: { state: FilterState, close: () => void }) {
  const { period } = state.filters
  const [range, setRange] = useState('startDate' in period)
  const [start, setStart] = useState('startDate' in period ? period.startDate : '')
  const [end, setEnd] = useState('endDate' in period ? period.endDate : '')
  const [month, setMonth] = useState('month' in period ? period.month : today().slice(0, 7))
  const [values, setValues] = useState(state.amounts)
  const [error, setError] = useState('')
  return <form className="tx-advanced" noValidate onSubmit={event => {
    event.preventDefault()
    if (range && !validRange(start, end)) return setError('Select two valid dates through today, with the start on or before the end.')
    if (!range && !validRange(month + '-01', month + '-01')) return setError('Select a valid month through this month.')
    const invalid = amountError(values)
    if (invalid) return setError(invalid)
    state.apply(range ? { startDate: start, endDate: end } : { month }, values)
    close()
  }}>
    <label>Period<select aria-label="Period" value={range ? 'range' : 'month'} onChange={e => setRange(e.target.value === 'range')}>
      <option value="month">Month</option><option value="range">Custom date range</option>
    </select></label>
    {range ? <>
      <label>Start date<input type="date" value={start} max={today()} onChange={e => setStart(e.target.value)} /></label>
      <label>End date<input type="date" value={end} max={today()} onChange={e => setEnd(e.target.value)} /></label>
    </> : <label>Month<input type="month" value={month} max={today().slice(0, 7)} onChange={e => setMonth(e.target.value)} /></label>}
    <label>Minimum amount (₹)<input inputMode="decimal" placeholder="0.00" value={values.minAmount}
      onChange={e => setValues({ ...values, minAmount: e.target.value })} /></label>
    <label>Maximum amount (₹)<input inputMode="decimal" placeholder="No maximum" value={values.maxAmount}
      onChange={e => setValues({ ...values, maxAmount: e.target.value })} /></label>
    <div className="actions"><button type="button" onClick={close}>Cancel</button><button className="add">Apply filters</button></div>
    {error && <p role="alert">{error}</p>}
  </form>
}

export function TransactionFilters({ state, categories }: { state: FilterState, categories: Category[] }) {
  const { filters: f, search, searchFor, change, amounts } = state
  const [open, setOpen] = useState(false)
  const choices = categories.filter(c => !f.type || f.type === c.type)
  const selected = choices.find(c => c.id === f.categoryId)
  const indicators = [
    f.type && (f.type === 'EXPENSE' ? 'Expense' : 'Income'), selected?.name, search.trim() && 'Search',
    amounts.minAmount && 'Min ₹' + amounts.minAmount, amounts.maxAmount && 'Max ₹' + amounts.maxAmount,
    'startDate' in f.period && 'Custom dates',
  ].filter(Boolean)
  return <>
    <div className="tx-filters">
      <div className="tx-search"><Search size={18} />
        <input type="search" placeholder="Search transactions" aria-label="Search transactions" maxLength={150}
          value={search} onChange={e => searchFor(e.target.value)} />
        {search && <button aria-label="Clear search" onClick={() => searchFor('')}><X /></button>}
      </div>
      <div className="tx-segments" role="group" aria-label="Filter by type">
        {(['', 'INCOME', 'EXPENSE'] as const).map(type => <button key={type} aria-pressed={f.type === type}
          onClick={() => change({ type })}>{type === '' ? 'All' : type === 'INCOME' ? 'Income' : 'Expense'}</button>)}
      </div>
      <select aria-label="Filter by category" value={f.categoryId} disabled={!choices.length}
        onChange={e => change({ categoryId: e.target.value })}>
        <option value="">All categories</option>
        {choices.map(c => <option key={c.id} value={c.id}>{c.name}{c.isArchived && ' (archived)'}</option>)}
      </select>
      <select aria-label="Sort transactions" value={f.sortBy + '-' + f.sortOrder} onChange={e => change({
        sortBy: e.target.value.startsWith('amount') ? 'amount' : 'transactionDate',
        sortOrder: e.target.value.endsWith('asc') ? 'asc' : 'desc',
      })}>
        <option value="transactionDate-desc">Newest first</option><option value="transactionDate-asc">Oldest first</option>
        <option value="amount-desc">Highest amount first</option><option value="amount-asc">Lowest amount first</option>
      </select>
      <button aria-expanded={open} onClick={() => setOpen(!open)}><SlidersHorizontal />Advanced filters</button>
      <button onClick={() => { state.clear(); setOpen(false) }}>Clear filters</button>
    </div>
    {open && <Advanced key={JSON.stringify(f.period)} state={state} close={() => setOpen(false)} />}
    {!!indicators.length && <div className="tx-tags" aria-label="Active filters">
      {indicators.map((text, i) => <span key={i}>{text}</span>)}
    </div>}
  </>
}
