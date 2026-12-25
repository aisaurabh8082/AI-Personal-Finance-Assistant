import { useSearchParams } from 'react-router'
import { z } from 'zod'
import { BudgetAlerts } from '../components/BudgetAlerts'
import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Sparkles } from 'lucide-react'
import { DashboardLayout } from '../components/DashboardLayout'
import { monthKey } from '../components/finance'
import { useBudgets } from '../hooks/useBudgets'
import type { BudgetOverview } from '../services/budget.service'
import { DeleteBudgetDialog, EditBudgetModal, SetBudgetModal } from '../components/BudgetDialogs'
import {
  BudgetError, BudgetSkeleton, BudgetSummary, CategoryBudgetCard, EmptyCategoryBudgets,
  OverallBudgetCard,
} from '../components/BudgetPanels'
import type { Budget } from '../validations/budget'
import '../styles/dashboard.css'
import '../styles/budgets.css'

type Modal = { kind: 'set' } | { kind: 'edit' | 'delete', item: Budget }

export function BudgetContent({ data, open }: { data: BudgetOverview, open: (modal: Modal) => void }) {
  const { month, overallBudget, categoryBudgets } = data
  const overall = overallBudget && { ...overallBudget, month, category: null }
  const actions = {
    edit: (item: Budget) => open({ kind: 'edit', item }),
    remove: (item: Budget) => open({ kind: 'delete', item }),
  }
  return <>
    <OverallBudgetCard item={overall} {...actions} />
    <BudgetSummary {...data} />
    <div className="panel"><BudgetAlerts data={data} /></div>
    <h2>Category budgets</h2>
    {categoryBudgets.length ? <div className="budget-grid">
      {categoryBudgets.map(row => <CategoryBudgetCard key={row.id} item={{ ...row, month, category: {
        id: row.categoryId, type: 'EXPENSE', name: row.categoryName, icon: row.categoryIcon,
        color: row.categoryColor, isArchived: row.isArchived,
      } }} {...actions} />)}
    </div> : <EmptyCategoryBudgets />}
  </>
}

export default function Budgets() {
  const [current] = useState(() => monthKey(new Date()))
  const [params, navigate] = useSearchParams()
  const requested = params.get('month') ?? ''
  const month = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(requested) && requested <= current ? requested : current
  const select = (month: string) => navigate({ month }, { replace: true })
  const target = z.uuid().safeParse(params.get('budget')).data
  const [modal, open] = useState<Modal>()
  const [notice, notify] = useState('')
  const state = useBudgets(month)
  const live = useBudgets(month === current ? '' : current)
  const currentPage = month === current ? state : live
  const { data, loading, refreshing, error, refresh } = state
  useEffect(() => {
    if (!data) return
    if (target) document.getElementById('budget-' + target)?.focus()
  }, [data, target, params])
  const setting = params.get('set') === '1' && requested === month
  const close = () => {
    open(undefined)
    if (setting) navigate({ month }, { replace: true })
  }
  const saved = (message: string) => { close(); notify(message) }
  function show(next: Modal) { notify(''); open(next) }
  function shift(delta: number) {
    const date = new Date(month + '-01T00:00:00Z')
    date.setUTCMonth(date.getUTCMonth() + delta)
    notify('')
    select(date.toISOString().slice(0, 7))
  }
  return <DashboardLayout title="Budget Management" alerts={{ month: current, ...currentPage }}>
    <div className="welcome budget-toolbar">
      <p>Plan monthly spending and track limits by category.</p>
      <div className="actions">
        <div className="period">
          <button aria-label="Previous month" disabled={month === '0001-01'} onClick={() => shift(-1)}><ChevronLeft /></button>
          <input aria-label="Budget month" type="month" min="0001-01" max={current} value={month}
            onChange={({ target }) => {
              if (/^\d{4}-(0[1-9]|1[0-2])$/.test(target.value) && target.value >= '0001-01' && target.value <= current) { notify(''); select(target.value) }
            }} />
          <button aria-label="Next month" disabled={month >= current} onClick={() => shift(1)}><ChevronRight /></button>
        </div>
        <button className="refresh" aria-label="Refresh budgets" disabled={loading || refreshing}
          onClick={() => { notify(''); refresh() }}><RefreshCw />{refreshing && 'Refreshing...'}</button>
        <button className="add" disabled={!data} onClick={() => show({ kind: 'set' })}><Plus />Set Budget</button>
      </div>
    </div>
    {loading && <BudgetSkeleton />}
    {notice && <p className="tx-notice" role="status">{notice}</p>}
    {error && <BudgetError message={(notice ? 'Change saved, but refresh failed. ' : '') + error} retry={refresh} />}
    {data && <BudgetContent data={data} open={show} />}
    <section className="panel budget-insights">
      <h3><Sparkles /> AI Budget Insights</h3>
      <p>Coming soon &middot; Get personalized budget recommendations based on your spending patterns.</p>
    </section>
    {(modal?.kind === 'set' || setting) && <SetBudgetModal page={state} currentPage={currentPage} month={month} close={close} saved={saved} />}
    {modal?.kind === 'edit' && <EditBudgetModal item={modal.item} close={close} saved={saved} />}
    {modal?.kind === 'delete' && <DeleteBudgetDialog item={modal.item} close={close} saved={saved} />}
  </DashboardLayout>
}
