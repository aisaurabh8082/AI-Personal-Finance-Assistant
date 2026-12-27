import { DashboardGoals } from '../components/DashboardGoals'
import { Link } from 'react-router'
import type { MutationResult } from '../hooks/useTransactions'
import { useEffect, useState } from 'react'
import { DashboardTransaction } from '../components/CategoryManager'
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Sparkles } from 'lucide-react'
import { DashboardLayout } from '../components/DashboardLayout'
import { DashboardBudget } from '../components/BudgetAlerts'
import { CashFlow, RecentTransactions, Spending, Summary } from '../components/FinancePanels'
import { useAuth } from '../hooks/useAuth'
import '../styles/dashboard.css'

import { monthKey } from '../components/finance'
import { useDashboard } from '../hooks/useDashboard'
import { DashboardError, DashboardSkeleton } from '../components/DashboardStatus'
import { useDashboardAnalytics } from '../hooks/useDashboardAnalytics'

export default function Dashboard() {
  const { session } = useAuth()
  const [notice, notify] = useState<MutationResult>()
  const [adding, setAdding] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const [selected, setSelected] = useState('')
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(timer)
  }, [])
  const hour = now.getHours()
  const greeting = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
  const current = monthKey(now)
  const month = selected && selected < current ? selected : current
  const { data, loading, refreshing, error, refresh, invalidate } = useDashboard(month)
  const preview = useDashboardAnalytics(month)
  if (session.status !== 'authenticated') return null
  const date = new Date(month + '-01T00:00:00Z')
  function shift(delta: number) {
    date.setUTCMonth(date.getUTCMonth() + delta)
    notify(undefined)
    setSelected(date.toISOString().slice(0, 7))
  }

  return <DashboardLayout alerts={{ month, data: data?.budget, loading, refreshing, error, refresh }}>
    <div className="welcome">
      <div><h2>Good {greeting}, {session.user.fullName.trim().split(/\s+/)[0]}!</h2>
        <p>Here’s your financial overview for {date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}.</p>
      </div>
      <div className="actions">
        <div className="period">
          <button aria-label="Previous month" disabled={month === '0001-01'} onClick={() => shift(-1)}><ChevronLeft /></button>
          <input aria-label="Dashboard month" type="month" min="0001-01" max={current} value={month}
            onChange={event => {
              if (event.target.validity.valid && /^\d{4}-\d{2}$/.test(event.target.value) && event.target.value <= current) {
                notify(undefined)
                setSelected(event.target.value)
              }
            }} />
          <button aria-label="Next month" disabled={month === current} onClick={() => shift(1)}><ChevronRight /></button>
        </div>
        <button className="refresh" aria-label="Refresh dashboard" title="Refresh dashboard"
          disabled={loading || refreshing} onClick={refresh}><RefreshCw />{refreshing && 'Refreshing…'}</button>
        <button className="add" onClick={() => { notify(undefined); setAdding(true) }}><Plus /> Add Transaction</button>
        {adding && <DashboardTransaction close={() => setAdding(false)} refresh={invalidate} onResult={result => {
          if (!result.keepOpen) setAdding(false)
          if (result.month) setSelected(result.month)
          notify(result)
          invalidate()
        }} />}
      </div>
    </div>
    {notice && !notice.keepOpen && !error && <div className="tx-notice" role={notice.saved ? 'status' : 'alert'}>
      {notice.message} {notice.month}
    </div>}
    {loading && <DashboardSkeleton />}
    {error && <DashboardError message={notice?.saved ? 'Change saved, but dashboard data could not be refreshed. ' + error : error} retry={refresh} />}
    {data && <>
      <Summary {...data.summary} current={data.month === current} />
      <div className="finance-grid" aria-busy={refreshing}>
        <CashFlow data={data.cashFlow} />
        <Spending categories={data.spendingBreakdown} total={data.summary.monthlyExpenses} />
        <RecentTransactions rows={data.recentTransactions} />
        <DashboardBudget data={data.budget} />
      </div>
      <DashboardGoals data={data.financialGoals} retry={refresh} />
      {preview.data && <section className="panel dashboard-analytics-preview"><div className="panel-heading"><h3>Analytics preview</h3>{preview.data.period && <a href={'/analytics?period=custom&startDate='+preview.data.period.start+'&endDate='+preview.data.period.end}>View Analytics</a>}</div><div className="metrics"><div><small>Net savings</small><strong>{preview.data.summary?.netSavings ?? 'N/A'}</strong></div><div><small>Savings rate</small><strong>{preview.data.summary?.savingsRate == null ? 'N/A' : preview.data.summary.savingsRate + '%'}</strong></div><div><small>Average daily spending</small><strong>{preview.data.spendingPatterns?.averageDailySpending ?? 'N/A'}</strong></div><div><small>Top category</small><strong>{preview.data.categories?.[0]?.name ?? 'N/A'}</strong></div></div></section>}
    </>}
    <section className="panel panel-heading"><div><h3><Sparkles size={18} /> AI Financial Insights</h3>
      <p>Explore spending patterns and savings opportunities with AI.</p></div>
      <Link className="add" to="/ai-insights">View AI Insights</Link></section>
  </DashboardLayout>
}
