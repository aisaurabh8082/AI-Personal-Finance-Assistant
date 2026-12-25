import { AlertTriangle, ChartPie, Layers, Receipt, Wallet, WalletCards } from 'lucide-react'
import { CategoryIcon, SummaryCard } from './FinancePanels'
import { money } from './finance'
import type { Category } from '../validations/transaction'

import { budgetName, type Budget } from '../validations/budget'

import type { BudgetStatus, BudgetSummary as Summary } from '../services/budget.service'

const labels = {
  ON_TRACK: 'On track', APPROACHING_LIMIT: 'Approaching limit', LIMIT_REACHED: 'Limit reached', EXCEEDED: 'Budget exceeded',
}

export function BudgetProgressBar({ utilization, name, status }: { utilization: string | null, name: string, status: BudgetStatus }) {
  if (!utilization) return <small>Utilization unavailable</small>
  const text = utilization + '% used'
  return <div className={'budget-meter ' + status}>
    <div className="panel-heading"><b>{labels[status]}</b><span>{text}</span></div>
    <progress max={100} value={Math.min(100, Number(utilization))} aria-label={name + ' utilization'}
      aria-valuetext={text + ', ' + labels[status]} />
  </div>
}

type Actions = { edit: (item: Budget) => void, remove: (item: Budget) => void }
function BudgetDetails({ item, edit, remove }: Actions & { item: Budget }) {
  return <>
    <small>{item.category ? 'Budget limit' : 'Monthly budget'}</small>
    <strong className="budget-limit">{money(item.amount)}</strong>
    <dl className="budget-values">
      <div><dt>Total expenses</dt><dd>{money(item.spent)}</dd></div>
      <div><dt>Remaining budget</dt><dd>{money(item.remaining)}</dd></div>
    </dl>
    <BudgetProgressBar status={item.status} utilization={item.utilization} name={budgetName(item)} />
    <div className="actions">
      <button onClick={() => edit(item)}>Edit Budget</button>
      <button className="tx-danger" onClick={() => remove(item)}>Delete Budget</button>
    </div>
  </>
}

export function CategoryBudgetCard(props: Actions & { item: Budget & { category: Category } }) {
  const { category } = props.item
  return <article id={'budget-' + props.item.id} tabIndex={-1} className="panel budget-item" aria-label={budgetName(props.item)}>
    <h3><span className="budget-icon" style={{ backgroundColor: category.color || '#087956' }}>
      <CategoryIcon name={category.icon} /></span>{budgetName(props.item)}</h3>
    <BudgetDetails {...props} />
  </article>
}

export function OverallBudgetCard({ item, ...actions }: Actions & { item: Budget | null }) {
  return <section id={item && 'budget-' + item.id || undefined} tabIndex={-1} className="panel budget-hero">
    <h3><WalletCards /> Overall monthly budget</h3>
    {item ? <BudgetDetails item={item} {...actions} /> : <>
      <strong className="budget-limit">No monthly budget set</strong>
      <p>Set a spending limit to track how much you have left each month.</p>
    </>}
  </section>
}

export function BudgetSummary({ totalExpenses, overallBudget, categoryBudgetCount, exceededCategoryBudgetCount }: Summary) {
  return <div className="metrics">
    <SummaryCard title="Total spent" value={money(totalExpenses)} icon={Receipt} />
    <SummaryCard title="Remaining budget" value={overallBudget ? money(overallBudget.remaining) : 'Not set'} icon={Wallet} />
    <SummaryCard title="Category budgets" value={String(categoryBudgetCount)} icon={Layers} />
    <SummaryCard title="Exceeded budgets" value={String(exceededCategoryBudgetCount)} icon={AlertTriangle} />
  </div>
}

export function EmptyCategoryBudgets() {
  return <section className="panel empty"><ChartPie /><strong>No category budgets set</strong>
    <p>Choose an expense category to give it a monthly spending limit.</p></section>
}

export function BudgetSkeleton() {
  return <div className="dashboard-loading" role="status" aria-label="Loading budgets">
    <div className="panel" />
  </div>
}

export function BudgetError({ retry, message }: { retry: () => void, message: string }) {
  return <section role="alert" className="panel empty"><h3>{message}</h3><button onClick={retry}>Retry</button></section>
}
