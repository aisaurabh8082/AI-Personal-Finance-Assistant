import { useSearchParams } from 'react-router'
import { useCallback, useState } from 'react'
import { Plus, Sparkles, Target } from 'lucide-react'
import { DashboardLayout } from '../components/DashboardLayout'
import { Dialog } from '../components/TransactionDialogs'
import { GoalDialogs } from '../components/GoalDialogs'
import { GoalCard, SavingsCard, Summary, type Selection } from '../components/GoalPanels'
import { Pages, QueryState } from '../components/GoalQueries'
import { categories, statuses, priorities, type GoalFilters } from '../types/goal.types'
import { useGoalMutations, useGoalQuery, useGoalRevision } from '../hooks/useGoals'
import { useAuth } from '../hooks/useAuth'
import { useDebounce } from '../hooks/useDebounce'
import { getGoals, getGoalSummary } from '../services/goal.service'
import { money } from '../components/finance'
import '../styles/dashboard.css'
import '../styles/goals.css'

const initial: GoalFilters = { search: '', priority: '', category: '', status: '', sortBy: 'createdAt',
  sortOrder: 'desc', includeArchived: false, page: 1, limit: 10 }

function GoalsContent({ userId }: { userId: string }) {
  const [params, navigate] = useSearchParams()
  const selectedId = params.get('goal')
  const [selection, select] = useState<Selection>()
  const selected: Selection | undefined = selectedId ? { action: 'View Details', id: selectedId } : selection
  const [filters, set] = useState(initial)
  const [search, type] = useState('')
  const settled = useDebounce(search.trim())
  if (filters.search !== settled) set({ ...filters, search: settled, page: 1 })
  const [revision, refresh] = useGoalRevision()
  const summary = useGoalQuery(getGoalSummary, revision)
  const list = useGoalQuery(useCallback((signal: AbortSignal) => getGoals(filters, signal), [filters]), revision)
  const [notice, notify] = useState('')
  const mutation = useGoalMutations(userId, (goal, replay) => {
    const hidden = selection?.action === 'Create Goal' && (
      (filters.category && goal.category !== filters.category) || (filters.priority && goal.priority !== filters.priority) ||
      (filters.status && goal.effectiveStatus !== filters.status) || !goal.name.toLowerCase().includes(filters.search.toLowerCase()))
    notify(replay ? 'Operation confirmed. Refreshing current balances.' :
      goal.name + ' saved · ' + statuses[goal.effectiveStatus] + (hidden ? '. Hidden by the current filters.' : ''))
    select(undefined)
  })
  function open(value?: Selection) {
    if (mutation.uncertain) refresh()
    mutation.clear()
    if (selectedId) navigate({}, { replace: true })
    select(value)
    notify('')
  }
  const page = list.data?.pagination
  if (page && filters.page === page.currentPage && page.currentPage > Math.max(1, page.totalPages)) {
    set({ ...filters, page: Math.max(1, page.totalPages) })
  }
  function dropdown(key: 'status' | 'category' | 'priority' | 'sortBy' | 'sortOrder', label: string, values: Record<string,string>) {
    return <select aria-label={label} value={filters[key]} onChange={event => set({ ...filters, page: 1,
      [key]: event.target.value, includeArchived: filters.includeArchived || event.target.value === 'ARCHIVED' })}>
      {Object.entries(values).map(([value, text]) => <option value={value} key={value}>{text}</option>)}
    </select>
  }
  const create = <button className="add" onClick={() => open({ action: 'Create Goal' })}><Plus />Create Goal</button>
  const pending = mutation.pending
  return <>
    <div className="welcome"><p>Plan your future. Track your dreams.</p>{create}</div>
    {notice && <p className="tx-notice" role="status">{notice}</p>}
    <QueryState query={summary} />
    {summary.data && <><Summary data={summary.data} /><SavingsCard data={summary.data} /></>}
    <div className="panel goal-filters tx-form">
      <input aria-label="Search by goal name" placeholder="Search by goal name" maxLength={100} value={search} onChange={e => type(e.target.value)} />
      {dropdown('status', 'Goal status', { '': 'All goals', ...statuses })}
      {dropdown('priority', 'Filter priority', { '': 'All priorities', ...priorities })}
      {dropdown('category', 'Filter category', { '': 'All categories', ...categories })}
      {dropdown('sortBy', 'Sort by', { createdAt: 'Created date', targetDate: 'Target date', progress: 'Completion percentage' })}
      {dropdown('sortOrder', 'Sort order', { desc: 'Descending', asc: 'Ascending' })}
      <label className="goal-check"><input type="checkbox" checked={filters.includeArchived} onChange={event =>
        set({ ...filters, page: 1, includeArchived: event.target.checked, status: filters.status === 'ARCHIVED' ? '' : filters.status })} />Include archived</label>
      <button onClick={() => { set(initial); type('') }}>Clear filters</button>
    </div>
    <QueryState query={list} />
    {list.data && (list.data.goals.length ? <div className="goal-grid">
      {list.data.goals.map(goal => <GoalCard key={goal.id} goal={goal} open={open}
        blocked={!summary.data || !!summary.error || summary.data.allocationShortfall !== '0.00' || summary.data.unallocatedSavings === '0.00'} />)}
    </div> : filters.search || filters.category || filters.status || filters.priority ? <p>No goals match these filters.</p>
      : <section className="panel goal-empty"><Target /><h2>No financial goals yet</h2><p>Create your first financial goal.</p>{create}</section>)}
    {page && <Pages data={page} label="Goal pages" change={patch => set({ ...filters, ...patch })} />}
    <aside className="panel welcome"><div><h2><Sparkles /> AI Goal Assistant</h2>
      <p>Personalized savings strategies · Goal completion predictions</p></div><strong>Coming soon</strong></aside>
    {pending ? <Dialog title="Confirm pending operation" busy close={() => undefined}>
      <p role="alert">{mutation.error?.message} The result is unconfirmed. Retry the original request to check it safely.</p>
      <p>{pending.kind} · {money(pending.body.amount)}</p>
      <button className="add" disabled={mutation.busy} onClick={() => mutation.run(pending)}>
        {mutation.busy ? 'Checking…' : 'Retry same request'}</button>
    </Dialog> : selected && <GoalDialogs key={selectedId ?? selected.action} selection={selected} open={open} mutation={mutation} close={() => open()} />}
    {!pending && !selection && mutation.error && <p role="alert">{mutation.error.message}</p>}
  </>
}

export default function Goals() {
  const { session } = useAuth()
  return session.status === 'authenticated' ? <DashboardLayout title="Financial Goals">
    <GoalsContent key={session.user.id} userId={session.user.id} />
  </DashboardLayout> : null
}
