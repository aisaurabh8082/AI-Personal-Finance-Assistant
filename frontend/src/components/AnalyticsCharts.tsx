import { useId } from 'react'
import { AreaChart, Area, BarChart, Bar, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { AnalyticsResponse } from '../services/analytics.service'
import { money } from './finance'
import '../styles/analytics-charts.css'

const green = '#07835f'
const red = '#e57978'
const compact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 })
const percent = (value: number | null) => value == null ? 'N/A' : value + '%'

function dateLabel(key: string, full = false) {
  const monthly = key.length === 7
  const date = new Date(monthly ? key + '-01' : key)
  if (Number.isNaN(date.getTime())) return key
  return date.toLocaleDateString('en-IN', {
    timeZone: 'UTC', month: 'short', day: monthly ? undefined : 'numeric',
    year: full ? 'numeric' : monthly ? '2-digit' : undefined,
  })
}

type Point = AnalyticsResponse['cashFlow'][number] | AnalyticsResponse['savings'][number]
function Details({ row }: { row?: Point }) {
  if (!row) return null
  return <div className="trend-tip">
    <b>{dateLabel(row.periodKey, true)}</b>
    {'cumulativeNetSavings' in row ? <>
      <p>Net savings {money(row.netSavings)}</p>
      <p>Cumulative savings {money(row.cumulativeNetSavings)}</p>
      <p>Savings rate {percent(row.savingsRate)}</p>
    </> : <>
      <p>Income {money(row.income)}</p>
      <p>Expenses {money(row.expenses)}</p>
      <p>Net cash flow {money(row.netSavings)}</p>
    </>}
  </div>
}

function axes() {
  const tick = { fontSize: 11, fill: '#58697e' }
  return <>
    <CartesianGrid vertical={false} stroke="#dae4ec" strokeDasharray="4 4" />
    <XAxis dataKey="periodKey" tickFormatter={key => dateLabel(key)} minTickGap={14}
      tick={tick} tickMargin={9} axisLine={false} tickLine={false} />
    <YAxis tickFormatter={compact.format} width={70} tick={tick} axisLine={false} tickLine={false} />
    <Tooltip content={({ payload }) => <Details row={payload?.[0]?.payload?.source} />} />
  </>
}

type Props = { data?: AnalyticsResponse, loading: boolean, error?: string }
export function AnalyticsCharts({ data, loading, error }: Props) {
  const gradient = useId()
  if (error || loading || !data || !data.summary.totalTransactionCount) {
    return <section className="panel" role="status" aria-busy={loading}>
      {error || (loading ? 'Loading cash flow and savings…' : data ? 'No transactions recorded for this period.' : 'Charts unavailable.')}
    </section>
  }
  const { totalIncome, totalExpenses, netSavings, savingsRate, expenseToIncomeRatio } = data.summary
  const flow = data.cashFlow.map(source => ({ source, periodKey: source.periodKey, income: Number(source.income), expenses: Number(source.expenses) }))
  const savings = data.savings.map(source => ({ source, periodKey: source.periodKey, cumulative: Number(source.cumulativeNetSavings) }))
  return <section className="analytics-grid trend-grid">
    <article className="panel" aria-label="Income vs Expenses">
      <h3>Income vs Expenses</h3>
      <div className="trend-values">
        <span>Total income<strong>{money(totalIncome)}</strong></span>
        <span>Total expenses<strong>{money(totalExpenses)}</strong></span>
      </div>
      <div className="trend-plot">
        {flow.length ? <ResponsiveContainer>
          <BarChart data={flow} margin={{ right: 12, top: 12 }}>
            {axes()}
            <Legend iconType="circle" iconSize={9} />
            <Bar name="Income" dataKey="income" fill={green} radius={[5,5,0,0]} maxBarSize={36} isAnimationActive={false} />
            <Bar name="Expenses" dataKey="expenses" fill={red} radius={[5,5,0,0]} maxBarSize={36} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer> : 'Cash flow series unavailable.'}
      </div>
      <footer>Net cash flow <strong>{money(netSavings)}</strong></footer>
    </article>
    <article className="panel" aria-label="Savings Trends">
      <h3>Savings Trends</h3>
      <div className="trend-values">
        <span>Net savings<strong>{money(netSavings)}</strong></span>
        <span>Savings rate<strong>{percent(savingsRate)}</strong></span>
      </div>
      <div className="trend-plot">
        {savings.length ? <ResponsiveContainer>
          <AreaChart data={savings} margin={{ right: 12, top: 12, bottom: 24 }}>
            <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={green} stopOpacity={0.24} />
              <stop offset="100%" stopColor={green} stopOpacity={0.03} />
            </linearGradient></defs>
            {axes()}
            <Area type="linear" dataKey="cumulative" name="Cumulative savings" stroke={green} strokeWidth={2.5}
              fill={`url(#${gradient})`} dot={savings.length === 1} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer> : 'Savings series unavailable.'}
      </div>
      <footer>Cumulative savings within this period
        {savingsRate != null && expenseToIncomeRatio != null && savingsRate >= 0 && savingsRate <= 100 && !netSavings.startsWith('-') && <>
          <div className="trend-split"><span>Savings {percent(savingsRate)}</span><span>Expenses {percent(expenseToIncomeRatio)}</span></div>
          <div className="trend-track"><div style={{ width: savingsRate + '%' }} /></div>
        </>}
      </footer>
    </article>
  </section>
}
