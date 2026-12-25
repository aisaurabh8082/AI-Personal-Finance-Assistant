import { lazy, Suspense, type ReactNode } from 'react'
import { ArrowDownLeft, ArrowUpRight, ChartNoAxesCombined, Tag, Home, ShoppingCart, Car, PiggyBank, ReceiptText, Wallet, WalletCards, type LucideIcon } from 'lucide-react'
import { money, categoryColor } from './finance'
import type { BudgetOverview, CashFlowItem, FinancialSummary, RecentTransaction, SpendingCategory } from '../services/dashboard'

export function CategoryIcon({ name }: { name?: string | null }) {
  switch (name) {
    case 'home': return <Home size={15} />
    case 'shopping-cart': return <ShoppingCart size={15} />
    case 'car': return <Car size={15} />
    case 'wallet': return <Wallet size={15} />
    default: return <Tag size={15} />
  }
}

const CashBars = lazy(() => import('./FinanceCharts').then(module => ({ default: module.CashBars })))
const Donut = lazy(() => import('./FinanceCharts').then(module => ({ default: module.Donut })))

export function SummaryCard({ title, value, icon: Icon, note }: {
  title: string, value: string, icon: LucideIcon, note?: ReactNode
}) {
  return <section className="panel metric">
    <span className="tile"><Icon /></span><h3>{title}</h3>
    <strong>{value}</strong>{note && <small>{note}</small>}
  </section>
}

export function Summary({ current, openingBalance, closingBalance, monthlyIncome, monthlyExpenses, netSavings, savingsRate }: FinancialSummary & { current: boolean }) {
  return <div className="metrics">
    <SummaryCard title={current ? 'Current Balance' : 'Closing Balance'} value={money(closingBalance)}
      icon={Wallet} note={'Opening Balance ' + money(openingBalance)} />
    <SummaryCard title="Monthly Income" value={money(monthlyIncome)} icon={ArrowDownLeft} />
    <SummaryCard title="Monthly Expenses" value={money(monthlyExpenses)} icon={ArrowUpRight} />
    <SummaryCard title="Savings Rate" icon={PiggyBank}
      value={savingsRate === null ? '—' : savingsRate + '%'}
      note={<>{savingsRate === null && <span>Requires income</span>}<span>Monthly Savings {money(netSavings)}</span></>} />
  </div>
}

function Empty({ icon: Icon, title, children }: { icon: LucideIcon, title: string, children: ReactNode }) {
  return <div className="empty"><span className="tile"><Icon /></span><strong>{title}</strong><p>{children}</p></div>
}

export function CashFlow({ data }: { data: CashFlowItem[] }) {
  return <section className="panel flow">
    <div className="panel-heading"><h3>Cash flow</h3><div className="key"><span>Income</span><span>Expenses</span></div></div>
    {data.some(row => row.income !== '0.00' || row.expenses !== '0.00')
      ? <Suspense fallback="Loading chart…"><CashBars data={data} /></Suspense>
      : <Empty icon={ChartNoAxesCombined} title="No cash flow yet">Income and expenses for these six months will appear here.</Empty>}
  </section>
}

export function Spending({ categories, total }: { categories: SpendingCategory[], total: string }) {
  const hasExpenses = categories.length > 0
  return <section className="panel">
    <h3>Spending breakdown</h3>
    <div className="spending">
      <div className="ring">
        {hasExpenses && <Suspense fallback="Loading…"><Donut data={categories} /></Suspense>}
        {!hasExpenses && <div className="blank-ring" />}
        <div><small>Total expenses</small><strong>{money(total)}</strong></div>
      </div>
      {hasExpenses ? <ul>{categories.map((item, index) => {
        return <li key={item.category.id}>
          <i style={{ background: categoryColor(item, index) }} /><CategoryIcon name={item.category.icon} />
          <span>{item.category.name} <small>{item.percentage}%</small></span>
          <b>{money(item.amount)}</b>
        </li>
      })}</ul> : <div><strong>No expenses yet</strong><p>Categories will appear as you spend.</p></div>}
    </div>
  </section>
}

export function RecentTransactions({ rows }: { rows: RecentTransaction[] }) {
  return <section className="panel">
    <div className="panel-heading"><h3>Recent transactions</h3><button disabled>View All · Coming soon</button></div>
    {rows.length ? <table aria-label="Recent transactions">
      <thead><tr>{['Description','Category','Date','Type','Amount'].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td>{row.description}</td><td>{row.category.name}</td>
        <td>{new Date(row.transactionDate).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'UTC' })}</td>
        <td className={row.type}>{row.type === 'INCOME' ? '↙ Income' : '↗ Expense'}</td><td>{money(row.amount)}</td>
      </tr>)}</tbody>
    </table> : <Empty icon={ReceiptText} title="No transactions yet">Your latest transactions will appear here.</Empty>}
  </section>
}

export function Budget({ budget }: { budget: BudgetOverview }) {
  return <section className="panel">
    <h3>Budget overview</h3>
    {budget == null && <Empty icon={WalletCards} title="No budget set">Set a monthly budget to track what’s left.</Empty>}
  </section>
}
