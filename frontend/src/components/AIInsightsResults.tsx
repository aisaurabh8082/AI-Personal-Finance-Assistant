import { estimatedCost } from './finance'
import { useState } from 'react'
import { Link } from 'react-router'
import { Activity, ArrowDownLeft, ArrowUpRight, CalendarDays, ChartPie, ChevronDown, CircleCheck,
  ClipboardList, Lightbulb, Percent, PiggyBank, Repeat, Search, Target, Wallet } from 'lucide-react'
import type { Evidence, Insight, InsightsResult } from '../services/ai-insights.service'
import { templates } from '../services/ai-insights.service'
import { amount, money } from './finance'
import { dateLabel, periodLabel } from './reporting'

const categories = {
  OVERVIEW: ['Overview', ClipboardList], INCOME: ['Income', ArrowDownLeft], SPENDING: ['Spending', Wallet],
  SAVINGS: ['Savings', PiggyBank], BUDGET: ['Budget', ChartPie], FINANCIAL_GOALS: ['Financial goals', Target],
  RECURRING_EXPENSES: ['Recurring expenses', Repeat], SPENDING_ANOMALIES: ['Spending anomalies', Search],
  FINANCIAL_HEALTH: ['Financial health', Activity],
} as const
const severity = { POSITIVE: 'Positive', INFORMATIONAL: 'Informational', WARNING: 'Warning', CRITICAL: 'Critical' }
const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
function evidenceValue(e: Evidence) {
  if (e.unit === 'INR') return money(e.value)
  return number.format(e.value) + ({ COUNT: '', PERCENT: '%', MULTIPLIER: '×', PERCENTAGE_POINTS: ' pp' } as const)[e.unit]
}

export function AIInsightEvidence({ evidence }: { evidence: Evidence[] }) {
  return <div className="ai-evidence">{evidence.map(e => <div key={e.id}>
    <span>{e.label}</span><strong>{evidenceValue(e)}</strong>
    {'snapshotDate' in e.scope ? <small>Snapshot · {dateLabel(e.scope.snapshotDate)}</small>
      : <small>{periodLabel(e.scope.reportingPeriod)}
        {e.scope.previousPeriod && <> vs {periodLabel(e.scope.previousPeriod)}</>}</small>}
  </div>)}</div>
}

export function AIInsightCard({ insight }: { insight: Insight }) {
  const [label, Icon] = categories[insight.category]
  return <article className={'panel ai-card ai-' + insight.severity}>
    <div className="ai-card-label"><Icon size={19} aria-hidden />{label}
      <span>{severity[insight.severity]}</span></div>
    <h3>{insight.title}</h3><p>{insight.description}</p>
    <div className="ai-proof"><small><CircleCheck size={14} aria-hidden /> Verified financial evidence</small>
      <AIInsightEvidence evidence={insight.evidence} /></div>
    <div className="ai-action"><Lightbulb size={18} aria-hidden /><div><strong>Recommended action</strong><p>{insight.recommendation}</p></div></div>
  </article>
}

export function AIInsightsSummary({ result }: { result: InsightsResult }) {
  const s = result.financialSummary
  const metrics = [
    ['Total income', amount(s.totalIncome), ArrowDownLeft, 'green'],
    ['Total expenses', amount(s.totalExpenses), ArrowUpRight, 'orange'],
    ['Net savings', amount(s.netSavings), PiggyBank, s.netSavings?.startsWith('-') ? 'red' : 'green'],
    ['Savings rate', s.savingsRate == null ? 'Unavailable' : number.format(s.savingsRate) + '%', Percent, 'purple'],
  ] as const
  return <section className="ai-summary" aria-label="Verified financial summary">
    <div className="panel-heading"><h3>{templates[result.templateId]}</h3>
      <span><CalendarDays size={16} aria-hidden />{periodLabel(result.reportingPeriod)}</span></div>
    {result.goalSnapshotDate && <p>Current goal snapshot · {dateLabel(result.goalSnapshotDate)}. Allocations show savings set aside for goals.</p>}
    <div className="metrics">{metrics.map(([label, value, Icon, color]) =>
      <div className={'panel ai-metric ' + color} key={label}><span><Icon size={17} aria-hidden />{label}</span>
        <strong>{value}</strong></div>)}</div>
  </section>
}

export function AIInsightsUsage({ result }: { result: InsightsResult }) {
  const { usage, durationMs, generatedAt } = result
  const rows = [
    ['Model', result.model], ['Input tokens', usage?.inputTokens], ['Output tokens', usage?.outputTokens],
    ['Total tokens', usage?.totalTokens], ['Request duration', number.format(durationMs) + ' ms'],
    ['Estimated API cost', estimatedCost(result.estimatedCostUsd)],
    ['Generated', new Date(generatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) + ' IST'],
  ]
  return <details className="panel ai-usage"><summary>Generation details <ChevronDown size={17} aria-hidden /></summary>
    <dl>{rows.map(([name,value]) => <div key={name}><dt>{name}</dt><dd>{value ?? 'Unavailable'}</dd></div>)}</dl>
    <Link to="/ai-usage">View AI Usage</Link>
  </details>
}

function SystemGuidance({ result }: { result: InsightsResult }) {
  const budget = result.templateId === 'BUDGET_ANALYSIS'
  const goal = result.templateId === 'FINANCIAL_GOALS'
  const unavailable = result.dataQuality.unavailableSections.some(key => budget ? key.includes('udget') : goal ? key === 'financialGoals' : key === 'advancedAnalytics')
  const label = unavailable ? 'Some records are unavailable' : budget ? 'No configured budgets' : goal ? 'No financial goals'
    : !result.dataQuality.hasActivity ? 'No recorded transactions' : result.templateId === 'SPENDING_ANALYSIS'
      ? 'No recorded expenses' : 'More spending history or patterns needed'
  return <section className="panel ai-system" role="status">
    <small>System guidance · No AI request made</small><h3>{label}</h3><p>{result.summary}</p>
    <Link to={budget ? '/budgets' : goal ? '/goals' : '/transactions'}>
      {budget ? 'View budgets' : goal ? 'View financial goals' : 'View transactions'} <ArrowUpRight size={16} /></Link>
  </section>
}

export function AIInsightsResults({ result, previous, failed }: { result: InsightsResult; previous: boolean; failed: boolean }) {
  const [filter, setFilter] = useState('All insights')
  const matches = result.insights.filter(i => filter === 'All insights' || filter === severity[i.severity])
  return <>
    {previous && <div role="status" className="ai-previous">Previous selection shown below. Generate again to review your new selection.</div>}
    {!previous && failed && <div role="status" className="ai-previous">Showing the last successful result. The latest request did not finish.</div>}
    <AIInsightsSummary result={result} />
    {result.status === 'INSUFFICIENT_DATA' ? <SystemGuidance result={result} /> : <>
      <section className="ai-review" aria-label="AI analysis">
        <h3>AI summary</h3><p>{result.summary}</p>
        {result.insights.length > 0 && <div className="ai-severity" role="group" aria-label="Filter by severity">
          {['All insights', ...Object.values(severity)].map(value => <button key={value} aria-pressed={filter === value}
            onClick={() => setFilter(value)}>{value === 'Warning' ? 'Warnings' : value}</button>)}
        </div>}
        <small role="status">{matches.length} of {result.insights.length} insights</small>
      </section>
      {matches.length ? <div className="ai-cards">{matches.map(i => <AIInsightCard insight={i} key={i.id} />)}</div>
        : <div className="panel">{result.insights.length ? 'No insights match this filter.' : 'The analysis returned no individual insights.'}</div>}
      {result.insights.some(i => i.category === 'BUDGET') && <p>Remaining budget measures spending against a limit. It does not show your bank balance.</p>}
    </>}
    {result.dataLimitations.length > 0 && <section className="panel ai-limits"><h3>Data limitations</h3>
      <ul>{result.dataLimitations.map(text => <li key={text}>{text}</li>)}</ul></section>}
    {result.status==='GENERATED' && <AIInsightsUsage result={result} />}
  </>
}
