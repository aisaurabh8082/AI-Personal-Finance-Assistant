import { TransactionPagination } from '../components/TransactionPagination'
import { TransactionFilters } from '../components/TransactionFilters'
import { useTransactionFilters } from '../hooks/useTransactionFilters'
import { CategoryManager } from '../components/CategoryManager'
import { useCategories } from '../hooks/useCategories'
import { useTransactionDetails, useTransactions, type MutationHandler, type MutationResult } from '../hooks/useTransactions'
import type { TransactionSummary as Summary } from '../services/transaction.service'
import { useEffect, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, ChartNoAxesCombined, Pencil, Plus, ReceiptText, Trash2 } from 'lucide-react'
import { DashboardLayout } from '../components/DashboardLayout'
import { SummaryCard, CategoryIcon } from '../components/FinancePanels'
import { Dialog, AddTransactionModal, DeleteTransactionDialog, EditTransactionModal } from '../components/TransactionDialogs'
import { money, monthKey } from '../components/finance'
import type { Transaction } from '../validations/transaction'
import '../styles/dashboard.css'

interface AddProps { add: () => void }

export function TransactionHeader({ current, month, select, add }: AddProps & { current: string, month?: string, select: (month: string) => void }) {
  return <div className="welcome">
    <div><h2>Transactions</h2><p>Track your income and expenses by month.</p></div>
    <div className="actions">
      {month ? <div className="period tx-month"><input aria-label="Transaction month" type="month" value={month}
        min="0001-01" max={current} onChange={e => { if (/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(e.target.value) && e.target.value <= current && e.target.validity.valid) select(e.target.value) }} /></div> : <button onClick={() => select(current)}>Use current month</button>}
      <button className="add" onClick={add}><Plus />Add Transaction</button>
    </div>
  </div>
}

export function TransactionSummary({ data }: { data: Summary }) {
  return <div className="metrics">
    <SummaryCard title="Total Income" value={money(data.totalIncome)} icon={ArrowDownLeft} />
    <SummaryCard title="Total Expenses" value={money(data.totalExpenses)} icon={ArrowUpRight} />
    <SummaryCard title="Net Cash Flow" value={money(data.netCashFlow)} icon={ChartNoAxesCombined} />
    <SummaryCard title="Total Transactions" value={data.transactionCount.toLocaleString("en-IN")} icon={ReceiptText} />
  </div>
}

interface Actions {
  edit: (row: Transaction) => void
  remove: (row: Transaction) => void
}
export function TransactionRow({ row, edit, remove }: Actions & { row: Transaction }) {
  const income = row.type === 'INCOME'
  return <tr>
    <td>{row.description}</td><td><span style={{ color: row.category.color ?? '#087956' }}><CategoryIcon name={row.category.icon} /></span> {row.category.name}{row.category.isArchived && ' (archived)'}</td>
    <td>{row.transactionDate}</td><td>{income ? 'Income' : 'Expense'}</td>
    <td className={income ? 'tx-income' : 'tx-danger'}>{income ? '+' : '−'}{money(row.amount)}</td>
    <td><button aria-label={'Edit ' + row.description} onClick={() => edit(row)}><Pencil /></button>
      <button aria-label={'Delete ' + row.description} onClick={() => remove(row)}><Trash2 /></button></td>
  </tr>
}

export function TransactionTable({ rows, ...actions }: Actions & { rows: Transaction[] }) {
  return <table aria-label="Transaction history">
    <thead><tr>{['Description', 'Category', 'Transaction Date', 'Type', 'Amount', 'Actions'].map(title =>
      <th key={title}>{title}</th>)}</tr></thead>
    <tbody>{rows.map(row => <TransactionRow key={row.id} row={row} {...actions} />)}</tbody>
  </table>
}

export function TransactionEmptyState({ filtered, add, clear }: AddProps & { filtered: boolean, clear: () => void }) {
  return <div className="empty tx-empty"><span className="tile"><ReceiptText /></span>
    <strong>{filtered ? 'No matching transactions' : 'No transactions recorded'}</strong>
    <p>{filtered ? 'Try a different month or clear your filters.' : 'Add your first income or expense to start tracking your cash flow.'}</p>
    <button className="add" onClick={filtered ? clear : add}>{filtered ? 'Reset search' : 'Add Transaction'}</button>
  </div>
}

type Modal = { kind: 'add' } | { kind: 'edit' | 'delete', row: Transaction }

export default function Transactions() {
  const [current, setCurrent] = useState(() => monthKey(new Date()))
  useEffect(() => {
    const timer = setInterval(() => setCurrent(monthKey(new Date())), 60000)
    return () => clearInterval(timer)
  }, [])
  const [modal, setModal] = useState<Modal | null>(null)
  const [notice, notify] = useState<MutationResult>()
  const [categoryRevision, changed] = useState(0)
  const store = useCategories(() => changed(n => n + 1))
  const categories = store.rows
  const state = useTransactionFilters(current, categories, store.status === 'ready')
  const { filtered, clear, change, filters: { period }, waitingForCategory, debouncing } = state
  const month = 'month' in period ? period.month : undefined
  const { history, summary, refresh } = useTransactions(state.query, debouncing || waitingForCategory, categoryRevision)
  const details = useTransactionDetails(modal?.kind === 'edit' ? modal.row.id : '')
  const add = () => { notify(undefined); setModal({ kind: 'add' }) }
  const close = () => setModal(null)
  const choose = (value: string) => { notify(undefined); change({ period: { month: value } }) }
  const onResult: MutationHandler = result => {
    window.dispatchEvent(new CustomEvent('budget-changed', { detail: monthKey(new Date()) }))
    if (!result.keepOpen) close()
    if (result.month && month && month !== result.month) choose(result.month)
    notify(result)
    refresh()
  }
  const failed = history.error ?? summary.error
  const pending = history.loading || summary.loading || debouncing
  const rows = history.data?.transactions
  const page = history.data?.pagination
  const correction = page && page.currentPage > Math.max(1, page.totalPages) ? Math.max(1, page.totalPages) : 0
  useEffect(() => {
    if (correction) change({ page: correction }, true)
  }, [correction, change])
  const label = 'month' in period ? new Date(period.month + '-01T00:00Z').toLocaleDateString('en-IN',
    { month: 'long', year: 'numeric', timeZone: 'UTC' }) : period.startDate + ' to ' + period.endDate
  const props = { categories, close, store, onResult }
  const unavailable = details.error?.status === 404
  return <DashboardLayout title="Transactions">
    <TransactionHeader current={current} month={month} select={choose} add={add} />
    {notice && !notice.keepOpen && !(failed && notice.saved) &&
      <div className="tx-notice" role={notice.saved ? 'status' : 'alert'}>{notice.message} {notice.month}
        {notice.id && rows && !correction && !rows.some(row => row.id === notice.id) &&
          ' This transaction is outside the current filters or page.'}</div>}
    {failed && <div className="panel" role="alert">
      {notice?.saved ? 'Change saved, but the displayed data could not be refreshed. ' : ''}{failed.message}
      <button onClick={refresh}>Retry</button>
    </div>}
    <h3>Summary for {label}</h3>
    {summary.loading && <div className="dashboard-loading" role="status" aria-label="Loading period summary">
      <div className="metrics">{[1,2,3,4].map(i => <div key={i} className="panel metric" />)}</div>
    </div>}
    {summary.data && <TransactionSummary data={summary.data} />}
    <section className="panel tx-history">
      <div className="panel-heading"><h3>Transaction history</h3>
        <button disabled={pending} onClick={() => { notify(undefined); refresh() }}>
          {pending ? 'Refreshing...' : 'Refresh'}</button>
        <button onClick={() => store.manage(true)}>Manage Categories</button>
      </div>
      <TransactionFilters state={state} categories={categories} />
      {store.status === 'error' && <p role="alert">Could not load categories.<button onClick={store.refresh}>Retry categories</button></p>}
      {(history.loading || debouncing || (waitingForCategory && store.status === 'loading')) &&
        <p role="status">{debouncing ? 'Searching...' : 'Loading transaction history...'}</p>}
      {page && !correction && <p role="status">{page.totalRecords} matching {page.totalRecords === 1 ? 'transaction' : 'transactions'}</p>}
      {rows && !correction && <TransactionTable rows={rows} edit={row => setModal({ kind: 'edit', row })} remove={row => setModal({ kind: 'delete', row })} />}
      {rows?.length === 0 && !correction && <TransactionEmptyState {...{ filtered, add, clear }} />}
      {page && !correction && <TransactionPagination data={page} change={change} />}
    </section>
    {modal?.kind === 'add' && <AddTransactionModal {...props} />}
    {modal?.kind === 'edit' && (details.data
      ? <EditTransactionModal transaction={details.data} {...props} />
      : <Dialog title="Edit Transaction" close={() => { close(); if (unavailable) refresh() }}>
        {details.error ? <div role="alert">{details.error.message}
          <button onClick={unavailable ? () => { close(); refresh() } : details.retry}>{unavailable ? 'Refresh' : 'Retry'}</button>
        </div> : <p role="status">Loading transaction details...</p>}
      </Dialog>)}
    {modal?.kind === 'delete' && <DeleteTransactionDialog transaction={modal.row} close={close} onResult={onResult} />}
    {store.managing && <CategoryManager store={store} />}
  </DashboardLayout>
}
