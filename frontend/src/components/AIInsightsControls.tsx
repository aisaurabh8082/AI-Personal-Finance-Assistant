import { AlertCircle, LoaderCircle, ShieldCheck, Sparkles } from 'lucide-react'
import { CustomDates } from './CustomDates'
import { periods } from './reporting'
import { templates, type Selection } from '../services/ai-insights.service'
import type { InsightsState } from '../hooks/useAIInsights'

export function AIInsightsFilters({ state }: { state: InsightsState }) {
  const { filters, setFilters, options, busy, disabled, invalid, seconds, dates, maxDate } = state
  if (!options) return null
  return <section className="panel ai-controls" aria-label="Insight settings">
    <div className="ai-fields">
      <label>Analysis type<select disabled={busy} value={filters.template}
        onChange={e => setFilters({ ...filters, template: e.target.value as Selection['template'] })}>
        {options.templates.map(key => <option key={key} value={key}>{templates[key]}</option>)}
      </select></label>
      <label>Reporting period<select disabled={busy} value={filters.period}
        onChange={e => setFilters({ ...filters, period: e.target.value as Selection['period'] })}>
        {options.periods.map(key => <option key={key} value={key}>{periods[key]}</option>)}
      </select></label>
      <button type="button" className="ai-generate" disabled={disabled} onClick={()=>state.generate()}>
        <Sparkles aria-hidden />{busy ? 'Generating…' : seconds ? 'Try again in ' + seconds + 's' : 'Generate AI Insights'}
      </button>
    </div>
    {filters.period === 'custom' && <fieldset disabled={busy} className="ai-dates">
      <legend>Custom dates · India time</legend>
      <CustomDates dates={dates} min={options.custom.minDate} max={maxDate} invalid={invalid}
        onChange={({ start, end }) => setFilters({ ...filters, startDate: start, endDate: end })} />
      {invalid && <span role="alert">Choose a valid range of up to {options.custom.maxDays} days, ending no later than today.</span>}
    </fieldset>}
    <p className="ai-privacy"><ShieldCheck size={17} aria-hidden />Generation uses API credits and sends selected financial figures to the configured AI provider.</p>
  </section>
}

export function AIInsightsLoading({ cancel }: { cancel: () => void }) {
  return <section className="panel ai-loading">
    <h3 role="status"><LoaderCircle className="ai-spin" aria-hidden /> Generating your financial insights…</h3>
    <div className="ai-skeleton" aria-hidden><div /><div /><div /></div>
    <div className="panel-heading"><p>Cancelling stops this browser request. The provider may still use API credits.</p>
      <button className="refresh" onClick={cancel}>Cancel request</button></div>
  </section>
}

const messages: Record<string, string> = {
  SESSION: 'Your session has expired. Sign in again.',
  FORBIDDEN: 'Access was blocked. Open Finance Assistant from its trusted address.',
  AI_DISABLED: 'AI insights are disabled on this server.',
  AI_NOT_CONFIGURED: 'The AI provider has not been configured.',
  AI_STRUCTURED_NOT_CONFIGURED: 'The server needs a structured output budget before insights can be generated.',
  AI_INVALID_API_KEY: 'The provider rejected the server credentials. Ask the administrator to review the configuration.',
  AI_INSUFFICIENT_QUOTA: 'The provider quota is exhausted. Ask the administrator to review usage and billing.',
  AI_RATE_LIMITED: 'The AI provider is limiting requests. Please wait before trying again.',
  LIMIT: 'Too many requests. Please wait before trying again.',
  AI_INSIGHTS_MINUTE_LIMIT: 'You reached the per-minute generation limit.',
  AI_INSIGHTS_DAY_LIMIT: 'You reached the daily generation limit.',
  AI_CONTEXT_CHANGED:'Financial data or preferences changed. Request an updated analysis.',
  AI_GENERATION_IN_PROGRESS:'A generation is already in progress.',
  AI_TOKEN_LIMIT_EXCEEDED:'Token limit reached. Check AI Settings.',
  AI_SPENDING_LIMIT_EXCEEDED:'Estimated spending limit reached. Check AI Settings.',
  AI_PRICING_UNAVAILABLE:'Pricing is unavailable. Spending controls have paused generation.',
  AI_USAGE_UNRESOLVED:'Previous provider usage requires review. Check AI Usage.',
  AI_CONTEXT_TOO_LARGE:'This analysis exceeds the input limit. Choose a shorter period.',
  AI_INPUT_GUARDRAIL_REJECTED:'The input did not pass safety checks.',
  AI_OUTPUT_GUARDRAIL_REJECTED:'The generated response failed safety checks and was discarded.',
  AI_CIRCUIT_OPEN:'The provider is temporarily unavailable. Cached insights may still be available.',
  AI_INSIGHTS_BUSY: 'Another generation request is running for this account.',
  AI_INSIGHTS_CAPACITY: 'The insights service is busy. Please try again shortly.',
  AI_UNSUPPORTED_STRUCTURED_MODEL: 'The configured model does not support this feature.',
  AI_MODEL_UNAVAILABLE: 'The configured model is unavailable.',
  AI_INSIGHTS_INVALID_REQUEST: 'Review the selected analysis type and dates.',
  NETWORK: 'Could not reach Finance Assistant. Check your internet connection.',
  AI_NETWORK_ERROR: 'The server could not reach the AI provider.',
  AI_DATABASE_SCHEMA: 'The AI database needs an update. Ask the administrator to apply the AI migrations.',
  AI_INTERNAL_ERROR: 'Insights processing failed. Check AI Usage before generating again.',
  AI_SCHEMA_CONFIGURATION: 'The response format needs a server configuration update.',
  AI_ACCESS_DENIED: 'The configured project lacks permission to use this provider resource.',
  AI_INVALID_REQUEST: 'The AI request was rejected. Ask the administrator to check the request configuration.',
  AI_PROVIDER_UNAVAILABLE: 'The AI provider is temporarily unavailable. Check AI Usage before trying again.',
  AI_PROVIDER_ERROR: 'The provider could not complete the request. Check AI Usage before trying again.',
  AI_TRACKING_FAILED: 'Usage recording failed. Check AI Usage before generating again. A provider charge may have occurred.',
  AI_TIMEOUT: 'The AI request timed out.',
  AI_REFUSAL: 'The provider declined this request. Try a different analysis type.',
  AI_INCOMPLETE_RESPONSE: 'The response was incomplete and could not be displayed.',
  AI_OUTPUT_LIMIT: 'The response exceeded the server output limit.',
  AI_EMPTY_RESPONSE: 'The AI provider returned no response.',
  AI_UNKNOWN_EVIDENCE: 'The financial evidence could not be verified.',
  AI_BUSINESS_RULE: 'The response did not pass the financial consistency checks.',
  AI_CONTEXT_FAILED: 'Your financial information could not be prepared.',
  AI_SCHEMA_INVALID: 'The AI response failed validation and was discarded.',
  AI_INVALID_JSON: 'The AI response could not be validated.',
  INVALID: 'The insights response was invalid or incomplete.',
  CANCELLED: 'Request cancelled. The provider may still use credits.',
  AI_CANCELLED: 'The request was cancelled.',
}

export function AIInsightsErrorState({ state }: { state: InsightsState }) {
  const code = state.error?.code ?? state.status?.reason
  const reload = !state.status?.available
  if (!code && !reload) return null
  return <section role="alert" className="panel ai-error">
    <div><AlertCircle size={19} aria-hidden /><strong>{code && Object.hasOwn(messages, code) ? messages[code] : 'Insights are temporarily unavailable. Please try again later.'}</strong></div>
    {reload ? <button type="button" onClick={state.refresh}>Check availability</button>
      : <p>Use Generate AI Insights to retry manually. Another request may consume additional credits.</p>}
  </section>
}
