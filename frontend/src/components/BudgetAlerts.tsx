import { enabled, severityRank } from '../hooks/useGoalNotifications'
import { goalLink } from '../services/goal.service'
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Bell, CircleAlert, WalletCards } from 'lucide-react'
import { Link } from 'react-router'
import { useNotifications } from '../hooks/useNotifications'
import { useBudgets } from '../hooks/useBudgets'
import type { BudgetOverview, BudgetStatus } from '../services/budget.service'
import { money, monthKey } from './finance'
import { CategoryIcon } from './FinancePanels'
import { BudgetProgressBar } from './BudgetPanels'
import '../styles/budgets.css'

const link = (month: string, id?: string) => '/budgets?month=' + month + (id ? '&budget=' + id : '')
const priority: Record<BudgetStatus, number> = { EXCEEDED: 0, LIMIT_REACHED: 1, APPROACHING_LIMIT: 2, ON_TRACK: 3 }

export function BudgetAlerts({ data, close }: { data: BudgetOverview, close?: () => void }) {
  const alerts = [...new Map(data.alerts.map(row => [row.id, row])).values()]
    .sort((a, b) => a.severity.localeCompare(b.severity))
  return <section className="budget-alerts" aria-label="Budget alerts">
    <h3>Budget alerts</h3>
    {!alerts.length && <p>{data.overallBudget || data.categoryBudgetCount
      ? 'All configured budgets are on track.' : 'Set a budget to receive spending alerts.'}</p>}
    {alerts.map(row => {
      return <BudgetAlertLink key={row.id} row={row} close={close} />
    })}
  </section>
}

function BudgetAlertLink({ row, close }: { row: BudgetOverview['alerts'][number], close?: () => void }) {
  const critical = row.severity === 'CRITICAL'
  const Icon = critical ? CircleAlert : AlertTriangle
  return <Link className={'budget-alert ' + row.severity} to={link(row.month, row.budgetId)} onClick={close}>
    <span><Icon size={16} aria-hidden /> {critical ? 'Critical' : 'Warning'} &middot; {row.month}</span>
    <strong>{row.title}</strong>
    <span>{row.message}</span>
    <b>{row.utilization}% used &middot; {row.exceededAmount ? money(row.exceededAmount) + ' over' : money(row.remaining) + ' remaining'}</b>
  </Link>
}

export function DashboardBudget({ data }: { data: BudgetOverview }) {
  const { overallBudget: overall, month } = data
  const preview = [...data.categoryBudgets].sort((a, b) => priority[a.status] - priority[b.status]).slice(0, 4)
  return <section className="panel dashboard-budget">
    <div className="panel-heading"><h3>Budget overview</h3><Link to={link(month)}>View All Budgets</Link></div>
    {overall ? <>
      <strong>Monthly budget {money(overall.amount)}</strong>
      <p>Spent {money(overall.spent)} &middot; Remaining {money(overall.remaining)}</p>
      <BudgetProgressBar name="Overall budget" {...overall} />
    </> : <>
      <h4><WalletCards size={18} /> No budget set</h4>
      <p>Spent {money(data.totalExpenses)} this month</p>
      <Link className="add" to={link(month) + '&set=1'}>Set Budget</Link>
    </>}
    <p>{data.categoryBudgetCount} category budgets &middot; {data.exceededCategoryBudgetCount} exceeded</p>
    {preview.map(row => <div className="budget-preview" key={row.id}>
      <Link to={link(month, row.id)}>
        <span className="budget-icon" style={{ backgroundColor: row.categoryColor || '#087956' }}>
          <CategoryIcon name={row.categoryIcon} />
        </span>{row.categoryName}{row.isArchived && ' (archived)'}
      </Link>
      <small>{money(row.spent)} spent of {money(row.amount)}</small>
      <BudgetProgressBar name={row.categoryName} {...row} />
    </div>)}
    <BudgetAlerts data={data} />
  </section>
}

export type AlertSource = Pick<ReturnType<typeof useBudgets>, 'data' | 'error' | 'loading' | 'refreshing' | 'refresh'> & { month: string }

export function BudgetBell({ source }: { source?: AlertSource }) {
  const [current, setCurrent] = useState(() => monthKey(new Date()))
  const [open, toggle] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const shared = source?.month === current ? source : undefined
  const standalone = useBudgets(shared ? '' : current)
  const { data, loading, refreshing, error, refresh } = shared ?? standalone
  const { observe, prefs, goals } = useNotifications()
  const [filter, choose] = useState('All')
  const active = goals.data?.alerts.filter(row => prefs && enabled(row, prefs)) ?? []
  const events = prefs?.goalMilestoneNotificationsEnabled ? goals.data?.achievements ?? [] : []
  const count = (data?.alerts.length ?? 0) + active.length
  const items = [...(filter === 'Goals' ? [] : data?.alerts ?? []),
    ...(filter === 'Budgets' ? [] : [...active, ...events])]
    .sort((a,b) => severityRank[a.severity] - severityRank[b.severity])
  const close = () => toggle(false)
  useEffect(() => {
    if (data && !refreshing && !error) observe(data)
  }, [data, refreshing, error, observe])
  useEffect(() => {
    const tick = () => setCurrent(monthKey(new Date()))
    const timer = window.setInterval(tick, 60000)
    window.addEventListener('focus', tick)
    return () => { clearInterval(timer); window.removeEventListener('focus', tick) }
  }, [])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) toggle(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return <div ref={root} className="budget-bell" onKeyDown={event => {
    if (event.key === 'Escape') { toggle(false); trigger.current?.focus() }
  }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) toggle(false) }}>
    <button ref={trigger} aria-label={(active.length || events.length ? 'Current budget and goal alerts' : 'Current budget alerts') + (count ? ', ' + count + ' active' : '')}
      aria-expanded={open} aria-busy={loading || refreshing} onClick={() => toggle(!open)}>
      <Bell />{!!count && <span>{count}</span>}
    </button>
    {open && <div className="panel budget-dropdown">
      {(loading || refreshing) && <p role="status">{loading ? 'Loading alerts...' : 'Refreshing alerts...'}</p>}
      {error && <div role="alert">{error}<button onClick={refresh}>Retry</button></div>}
      <div className="notice-tabs" role="group" aria-label="Notification filters">
        {['All','Budgets','Goals'].map(label => <button key={label} aria-pressed={filter === label}
          onClick={() => choose(label)}>{label}</button>)}
      </div>
      {filter !== 'Budgets' && goals.error && <p>{goals.error} <button onClick={goals.refresh}>Retry goals</button></p>}
      <small>{count} active alerts · {events.length} recent achievements</small>
      <section className="budget-alerts" aria-label="Notifications">
        {items.map(row => 'kind' in row
          ? <Link key={row.id} className={'budget-alert ' + row.severity} to={goalLink(row)} onClick={close}>
            <span>{row.severity.toLowerCase()} · Goals</span><strong>{row.title}</strong>
            <span>{row.message}</span>
            {row.allocationShortfall && <b>{money(row.allocationShortfall)} shortfall</b>}
            {row.remainingAmount && <b>{money(row.remainingAmount)} remaining</b>}
            {row.achievedAt && <time dateTime={row.achievedAt}>{new Date(row.achievedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</time>}
          </Link>
          : <BudgetAlertLink key={row.id} row={row} close={close} />)}
      </section>
      {!items.length && data && filter !== 'Goals' && <BudgetAlerts data={data} close={close} />}
      {!items.length && filter === 'Goals' && goals.data && <p>No goal notifications.</p>}
      <Link to="/goals" onClick={close}>View All Goals</Link>{' · '}
      <Link to={link(current)} onClick={() => toggle(false)}>View All Budgets</Link>
    </div>}
  </div>
}
