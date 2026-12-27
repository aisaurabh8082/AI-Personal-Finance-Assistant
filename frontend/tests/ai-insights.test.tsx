import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AppRoutes } from '../src/AppRoutes'
import { retryTime } from '../src/services/ai-insights.service'
import { available, generated, options, user } from './insights-fixture'

const send = vi.fn<(init: RequestInit) => Promise<Response>>()
const ok = (data: unknown) => Response.json({ status: 'success', data })
const error = (code: string, status = 502, headers?: HeadersInit) =>
  Response.json({ status: 'error', code, message: 'PRIVATE RAW STACK' }, { status, headers })
let status: { available: boolean; enabled: boolean; configured: boolean; reason: string | null }
let account: typeof user | null
const reads: string[] = []
beforeEach(() => {
  status = available
  account = user
  reads.length = 0
  send.mockReset().mockImplementation(async () => ok(generated))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/me')) return account ? ok({ user: account }) : error('session',401)
    if (url.endsWith('/logout')) { account = null; return ok({}) }
    if (url.endsWith('/generate')) return send(init)
    if (url.includes('/ai/insights/')) {
      reads.push(url)
      return ok(url.endsWith('/status') ? status : options)
    }
    return ok({})
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
function mount() {
  return render(<StrictMode><MemoryRouter initialEntries={['/ai-insights']}><AppRoutes /></MemoryRouter></StrictMode>)
}
async function start() {
  mount()
  return screen.findByRole('button', { name: 'Generate AI Insights' }) as Promise<HTMLButtonElement>
}
const select = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const waitResult = () => screen.findByText('Little room in the budget')

test('guests are redirected without reading insight endpoints', async () => {
  account = null
  mount()
  await screen.findByLabelText(/Email/i)
  expect(reads).toHaveLength(0)
  expect(send).not.toHaveBeenCalled()
})

test('strict mode loads options only and validates dates before explicit POST', async () => {
  const button = await start()
  expect(screen.getByRole('link', { name: 'AI Insights' }).getAttribute('aria-current')).toBe('page')
  expect(reads.some(url => url.endsWith('/status'))).toBe(true)
  expect(reads.some(url => url.endsWith('/options'))).toBe(true)
  expect(screen.getByText('Available')).toBeTruthy()
  expect(screen.getByText('What’s in your analysis')).toBeTruthy()
  select('Analysis type','SAVINGS_ANALYSIS')
  select('Reporting period','custom')
  expect(button.disabled).toBe(true)
  select('Start date','2024-01-01')
  select('End date','2025-01-01')
  expect(button.disabled).toBe(true)
  select('End date','2023-12-31')
  expect(button.disabled).toBe(true)
  select('End date','2024-01-31')
  expect(send).not.toHaveBeenCalled()
  send.mockResolvedValueOnce(ok({ ...generated, templateId: 'SAVINGS_ANALYSIS', reportingPeriod: {
    startInclusive: '2024-01-01', endExclusive: '2024-02-01', period: 'custom',
  } }))
  fireEvent.click(button)
  await waitResult()
  const init = send.mock.calls[0][0]
  expect(init).toMatchObject({ credentials: 'include', method: 'POST', headers: { 'Content-Type': 'application/json' } })
  expect(JSON.parse(String(init.body))).toEqual({ template: 'SAVINGS_ANALYSIS', period: 'custom', startDate: '2024-01-01', endDate: '2024-01-31' })
  expect(screen.getAllByText(/31 Jan 2024/).length).toBeGreaterThan(0)
  screen.getByText(/Current goal snapshot.*26 Dec 2026/)
  select('Reporting period','last_month')
  screen.getByText(/Previous selection/)
  expect(send).toHaveBeenCalledTimes(1)
})

test('duplicate prevention, cancellation, late response and manual regeneration', async () => {
  const pending = Promise.withResolvers<Response>()
  send.mockReturnValueOnce(pending.promise)
  const button = await start()
  fireEvent.click(button)
  fireEvent.click(button)
  expect(send).toHaveBeenCalledTimes(1)
  screen.getByText(/Generating your financial insights/)
  fireEvent.click(screen.getByText('Cancel request'))
  expect(send.mock.calls[0][0].signal?.aborted).toBe(true)
  fireEvent.click(button)
  await waitResult()
  await act(async () => pending.resolve(ok({ ...generated, summary: 'Stale result' })))
  expect(screen.queryByText('Stale result')).toBeNull()
  expect(send).toHaveBeenCalledTimes(2)
})

test('formats exact money, zero, loss, missing rates, extra evidence units and missing usage', async () => {
  const scope = { reportingPeriod: generated.reportingPeriod }
  const more = ['PERCENTAGE_POINTS','MULTIPLIER','COUNT'].map((unit,i) => ({ id: unit, unit, label: unit, value: i+1, scope }))
  send.mockResolvedValueOnce(ok({ ...generated, usage: undefined, insights: [{ ...generated.insights[1], evidence: more }],
    financialSummary: { totalIncome: '0.00', totalExpenses: '123456.78', netSavings: '-123456.78', savingsRate: null } }))
  fireEvent.click(await start())
  await screen.findByText('-₹1,23,456.78')
  for (const text of ['₹0','1 pp','2×','3']) screen.getByText(text)
  fireEvent.click(screen.getByText('Generation details'))
  expect(screen.getAllByText('Unavailable')).toHaveLength(4)
  screen.getByText('Demo model')
})

test('filters preserve priority order and do not issue requests', async () => {
  fireEvent.click(await start())
  await waitResult()
  expect(screen.getAllByRole('article').map(a => a.querySelector('h3')?.textContent)).toEqual(generated.insights.map(i => i.title))
  screen.getByText('91.67%')
  screen.getByText('Snapshot · 26 Dec 2026')
  fireEvent.click(screen.getByText('Critical'))
  screen.getByText('No insights match this filter.')
  fireEvent.click(screen.getByText('Warnings'))
  screen.getByText('1 of 3 insights')
  fireEvent.click(screen.getByText('All insights'))
  screen.getByText('3 of 3 insights')
  expect(send).toHaveBeenCalledTimes(1)
})

test('generated text cannot create links, images or scripts', async () => {
  const html = '<img src=x onerror=alert(1)><script>alert(1)</script><a href="javascript:evil()">Click</a>'
  send.mockResolvedValueOnce(ok({ ...generated, insights: [{ ...generated.insights[0], description: html }] }))
  fireEvent.click(await start())
  await screen.findByText(html)
  expect(document.querySelector('.ai-card img,.ai-card script,.ai-card a')).toBeNull()
})

test.each([
  ['BUDGET_ANALYSIS','No configured budgets','/budgets'], ['FINANCIAL_GOALS','No financial goals','/goals'],
  ['FINANCIAL_OVERVIEW','No recorded transactions','/transactions'],
  ['SPENDING_ANOMALIES','More spending history or patterns needed','/transactions'],
])('system guidance for %s', async (template,title,href) => {
  send.mockResolvedValueOnce(ok({ ...generated, status: 'INSUFFICIENT_DATA', source: 'SYSTEM', providerRequestMade: false,
    model: null, usage: undefined, insights: [], summary: 'Guidance from backend', templateId: template,
    dataQuality: { hasActivity: template === 'SPENDING_ANOMALIES', unavailableSections: [] } }))
  const button = await start()
  select('Analysis type',template)
  fireEvent.click(button)
  await screen.findByText(title)
  screen.getByText('Guidance from backend')
  expect(document.querySelector('.ai-system a')?.getAttribute('href')).toBe(href)
  expect(screen.queryByText('AI summary')).toBeNull()
})

test('valid empty insights are distinct from system guidance', async () => {
  send.mockResolvedValueOnce(ok({ ...generated, insights: [] }))
  fireEvent.click(await start())
  await screen.findByText(/no individual insights/)
  screen.getByText(generated.disclaimer)
})

test.each([
  ['AI_DISABLED','Disabled'], ['AI_STRUCTURED_NOT_CONFIGURED','Not configured'],
  ['AI_UNSUPPORTED_STRUCTURED_MODEL','Temporarily unavailable'],
])('unavailable %s disables generation', async (reason,label) => {
  status = { ...available, enabled: reason !== 'AI_DISABLED', available: false, reason }
  const button = await start()
  screen.getByText(label)
  expect(button.disabled).toBe(true)
  expect(send).not.toHaveBeenCalled()
})

test.each([
  ['AI_DATABASE_SCHEMA',/database needs an update/], ['AI_INTERNAL_ERROR',/Insights processing failed/],
  ['AI_SCHEMA_CONFIGURATION',/response format needs/], ['AI_ACCESS_DENIED',/lacks permission/],
  ['AI_PROVIDER_UNAVAILABLE',/provider is temporarily unavailable/], ['AI_PROVIDER_ERROR',/provider could not complete/],
  ['AI_INSUFFICIENT_QUOTA',/quota is exhausted/], ['AI_TIMEOUT',/timed out/], ['AI_REFUSAL',/declined/],
  ['AI_UNKNOWN_EVIDENCE',/could not be verified/], ['AI_INVALID_API_KEY',/rejected the server credentials/],
  ['AI_INCOMPLETE_RESPONSE',/response was incomplete/], ['AI_RATE_LIMITED',/provider is limiting/],
  ['AI_INSIGHTS_BUSY',/already running|is running/], ['AI_SCHEMA_INVALID',/failed validation/],
])('sanitizes %s without automatic retries', async (code,message) => {
  send.mockResolvedValueOnce(error(code))
  fireEvent.click(await start())
  await screen.findByText(message)
  expect(document.body.textContent).not.toContain('PRIVATE RAW STACK')
  expect(send).toHaveBeenCalledTimes(1)
})

test('rate limit honors supplied seconds and never invents a delay', async () => {
  expect(retryTime(null)).toBeUndefined()
  expect(retryTime('invalid')).toBeUndefined()
  const future = new Date(Date.now() + 30000).toUTCString()
  expect(retryTime(future)).toBe(Date.parse(future))
  send.mockResolvedValueOnce(error('AI_INSIGHTS_MINUTE_LIMIT',429,{ 'Retry-After':'1' }))
  const button = await start()
  fireEvent.click(button)
  await screen.findByText(/Try again in 1s/)
  expect(button.disabled).toBe(true)
  await waitFor(() => expect(button.disabled).toBe(false))
  expect(send).toHaveBeenCalledTimes(1)
  fireEvent.click(button)
  await waitResult()
})

test('network and malformed responses allow manual retry', async () => {
  send.mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce(ok({ bad: true }))
  const button = await start()
  fireEvent.click(button)
  await screen.findByText(/Could not reach/)
  fireEvent.click(button)
  await screen.findByText(/invalid or incomplete/)
  expect(send).toHaveBeenCalledTimes(2)
})

test('a mismatched period is rejected and the previous result stays labeled', async () => {
  const button = await start()
  fireEvent.click(button)
  await waitResult()
  send.mockResolvedValueOnce(ok({ ...generated, summary: 'Wrong selection', reportingPeriod: {
    ...generated.reportingPeriod, period: 'last_month',
  } }))
  fireEvent.click(button)
  await screen.findByText(/last successful result/)
  expect(screen.queryByText('Wrong selection')).toBeNull()
  expect(send).toHaveBeenCalledTimes(2)
})

test('expired generation session clears the last result and returns to sign in', async () => {
  const button = await start()
  fireEvent.click(button)
  await waitResult()
  account = null
  send.mockResolvedValueOnce(error('session',401))
  fireEvent.click(button)
  await screen.findByText('Welcome back')
  expect(screen.queryByText('Little room in the budget')).toBeNull()
})

test('session change discards results, logout aborts pending work', async () => {
  fireEvent.click(await start())
  await waitResult()
  account = { ...user, id: 'other', fullName: 'Other Member' }
  fireEvent.focus(window)
  await screen.findByRole('button', { name: 'Profile for Other Member' })
  expect(screen.queryByText('Little room in the budget')).toBeNull()
  const pending = Promise.withResolvers<Response>()
  send.mockReturnValueOnce(pending.promise)
  fireEvent.click(await screen.findByRole('button', { name: 'Generate AI Insights' }))
  fireEvent.click(screen.getByRole('button',{ name:'Logout' }))
  await waitFor(() => expect(send.mock.calls[1][0].signal?.aborted).toBe(true))
  await act(async () => pending.resolve(ok(generated)))
  expect(screen.queryByText('Little room in the budget')).toBeNull()
})

test('shows the recorded estimate and usage link without generating again',async()=>{
  send.mockResolvedValueOnce(ok({...generated,estimatedCostUsd:'0.000004'}))
  fireEvent.click(await start())
  await waitResult()
  fireEvent.click(screen.getByText('Generation details'))
  expect(screen.getAllByText(/0\.000004/)).toHaveLength(2)
  expect(screen.getByRole('link',{name:'View AI Usage'}).getAttribute('href')).toBe('/ai-usage')
  expect(send).toHaveBeenCalledTimes(1)
})

test('cached generation stays free until explicit fresh action',async()=>{
  send.mockResolvedValueOnce(ok({...generated,cacheHit:true,providerRequestMade:false,
    usage:{totalTokens:0,inputTokens:0,outputTokens:0},estimatedCostUsd:'0',remainingGenerations:6}))
  fireEvent.click(await start())
  await screen.findByText('Cached result')
  expect(screen.getByText(/6 generations remaining/)).toBeTruthy()
  expect(send).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('Generate Fresh Insights'))
  await screen.findByText('Fresh AI generation')
  expect(JSON.parse(String(send.mock.calls[1]?.[0].body)).forceRefresh).toBe(true)
})

test.each([['AI_CIRCUIT_OPEN','temporarily unavailable'],['AI_OUTPUT_GUARDRAIL_REJECTED','failed safety checks'],
  ['AI_TOKEN_LIMIT_EXCEEDED','Token limit reached'],['AI_SPENDING_LIMIT_EXCEEDED','spending limit reached']])(
  'safe failure without automatic retry %s',async(code,text)=>{
    send.mockResolvedValueOnce(error(code,503))
    fireEvent.click(await start())
    expect((await screen.findByRole('alert')).textContent).toContain(text)
    expect(send).toHaveBeenCalledTimes(1)
  })
