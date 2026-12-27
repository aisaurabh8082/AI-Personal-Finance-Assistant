import { Link } from 'react-router'
import { estimatedCost } from '../components/finance'
import { ChartNoAxesCombined, FileCheck2, Lightbulb, ShieldCheck, Sparkles } from 'lucide-react'
import { DashboardLayout } from '../components/DashboardLayout'
import { AIInsightsErrorState, AIInsightsFilters, AIInsightsLoading } from '../components/AIInsightsControls'
import { AIInsightsResults } from '../components/AIInsightsResults'
import { useAIInsights, type InsightsState } from '../hooks/useAIInsights'
import '../styles/ai-insights.css'

function availability(state: InsightsState) {
  const status = state.status
  if (!status) return state.error ? 'Temporarily unavailable' : 'Checking availability…'
  if (!status.enabled || status.reason === 'AI_DISABLED') return 'Disabled'
  if (!status.configured || status.reason === 'AI_STRUCTURED_NOT_CONFIGURED') return 'Not configured'
  return status.available ? 'Available' : 'Temporarily unavailable'
}

function Welcome() {
  const steps = [
    [ChartNoAxesCombined, 'Financial patterns', 'Explore how your income, spending and savings changed over time.'],
    [FileCheck2, 'Supporting evidence', 'Check each observation against figures from your recorded activity.'],
    [Lightbulb, 'Practical next steps', 'Review suggested actions and decide what fits your priorities.'],
  ] as const
  return <section className="panel ai-welcome">
    <h3>What’s in your analysis</h3>
    <div>{steps.map(([Icon,title,description]) => <div key={title}>
      <span><Icon size={21} aria-hidden /></span><strong>{title}</strong><p>{description}</p>
    </div>)}</div>
  </section>
}

export default function AIInsights() {
  const state = useAIInsights()
  const { result, status, busy, error } = state
  return <DashboardLayout title="AI Insights">
    <div className="ai-page">
      <section className="ai-hero">
        <div className="ai-orbit" aria-hidden="true"><i /><i /><Sparkles size={55} strokeWidth={1.45} /></div>
        <div className="ai-tag" role="status" data-ready={status?.available}><Sparkles size={15} aria-hidden />{availability(state)}</div>
        <h2>AI Financial Insights</h2>
        <p>Explore your records, understand spending patterns and find your next step.</p>
      </section>
      {!status && !error && <div role="status" className="panel">Loading analysis options…</div>}
      <Link to="/ai-settings">AI Settings</Link>
      <AIInsightsFilters state={state} />
      {!busy && result?.status==='GENERATED' && <section className="panel">
        <strong>{result.cacheHit?'Cached result':'Fresh AI generation'}</strong>
        <p>Generated {new Date(result.generatedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST
          {result.expiresAt && ' · Cache expires '+new Date(result.expiresAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST'}</p>
        <p>This request used {result.usage?.totalTokens??'unknown'} tokens · Estimated cost {estimatedCost(result.estimatedCostUsd)}
          {result.remainingGenerations!==undefined && ' · '+result.remainingGenerations+' generations remaining today'}</p>
        <button className="refresh" disabled={state.disabled} onClick={()=>state.generate(true)}>Generate Fresh Insights</button>
        <small> Fresh generation may consume API credits.</small>
      </section>}
      {(error || (status && !status.available)) && <AIInsightsErrorState state={state} />}
      {busy ? <AIInsightsLoading cancel={state.cancel} /> : result ?
        <AIInsightsResults key={result.requestId} result={result} previous={Boolean(state.previous)} failed={Boolean(error)} />
        : status?.available && !error && <Welcome />}
      <footer className="ai-disclaimer"><ShieldCheck size={19} aria-hidden /><div>
        <strong>{result?.disclaimer ?? 'For educational use only. This is not professional financial advice.'}</strong>
        <p>AI insights depend on your recorded information and may be incomplete or inaccurate. No financial actions are taken automatically.</p>
      </div></footer>
    </div>
  </DashboardLayout>
}
