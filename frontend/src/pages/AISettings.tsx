import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { z } from 'zod'
import { ShieldCheck } from 'lucide-react'
import { DashboardLayout } from '../components/DashboardLayout'
import { estimatedCost } from '../components/finance'
import { useAuth } from '../hooks/useAuth'
import { apiRequest } from '../services/api'
import { SessionExpired } from '../services/auth'
import '../styles/ai-usage.css'
import '../styles/ai-settings.css'

const count=z.number().int().nonnegative()
const usd=z.string().regex(/^\d{1,10}(\.\d{1,12})?$/).nullable()
const limits=z.object({dailyTokens:count,monthlyTokens:count,dailyGenerations:count,dailyUsd:usd,monthlyUsd:usd,cacheHours:count})
const preferences=z.object({settings:limits.extend({caching:z.boolean()}),maximum:limits,guardrails:z.literal(true)})
const period=z.object({tokens:count,generations:count,usd:z.string(),pending:count,unknown:count})
const status=z.object({daily:period,monthly:period})
const labels={dailyGenerations:'Daily generations',dailyTokens:'Daily tokens',monthlyTokens:'Monthly tokens',
  dailyUsd:'Daily spending (USD)',monthlyUsd:'Monthly spending (USD)'}
type Field=keyof typeof labels
const keys=Object.keys(labels) as Field[]

async function request(path:string,method='GET',body?:unknown,signal?:AbortSignal){
  const response=await apiRequest('/api/ai/'+path,{method,signal,credentials:'include',cache:'no-store',
    ...(body!==undefined && {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})
  if(response.status===401)throw new SessionExpired()
  if(!response.ok)throw new Error()
  return (await response.json()).data
}

export default function AISettings(){
  const {verifySession}=useAuth()
  const [prefs,setPrefs]=useState<z.infer<typeof preferences>>()
  const [usage,setUsage]=useState<z.infer<typeof status>>()
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [revision,setRevision]=useState(0)
  useEffect(()=>{
    const c=new AbortController()
    Promise.all(['settings','limits/status'].map(path=>request(path,'GET',undefined,c.signal))).then(([data,used])=>{
      if(c.signal.aborted)return
      setUsage(status.parse(used))
      setPrefs(preferences.parse(data))
    }).catch(err=>{
      if(c.signal.aborted)return
      if(err instanceof SessionExpired)void verifySession()
      setError('Unable to load AI settings.')
    })
    return ()=>c.abort()
  },[revision,verifySession])

  async function write(clear:boolean){
    if(!prefs||busy)return
    if(clear&&!window.confirm('Clear all your cached financial insights? Usage history will remain.'))return
    setMessage('')
    setError('')
    setBusy(true)
    try{
      if(clear)await request('cache','DELETE',{})
      else setPrefs(preferences.parse(await request('settings','PATCH',prefs.settings)))
      setMessage(clear?'Cached insights cleared.':'Preferences saved. Previous cached insights cleared.')
    }catch(err){
      if(err instanceof SessionExpired)void verifySession()
      setError('Could not apply changes. Check your limits and try again.')
    }finally{setBusy(false)}
  }

  const settings=prefs?.settings
  const invalid=prefs && (!limits.safeParse(prefs.settings).success || keys.some(key=>{
    const cap=prefs.maximum[key], value=prefs.settings[key]
    return cap!==null && (value===null || Number(value)>Number(cap))
  }))
  return <DashboardLayout title="AI Settings"><div className="meter-page preferences-ai">
    <div className="panel-heading"><Link to="/ai-insights">AI Insights</Link><Link to="/ai-usage">View AI Usage</Link></div>
    {error && <div role="alert">{error} {!prefs&&<button onClick={()=>{setError('');setRevision(revision+1)}}>Retry</button>}</div>}
    {!prefs&&!error && <div role="status">Loading AI settings…</div>}
    {prefs && settings && usage && <>
      <div className="meter-note"><ShieldCheck size={18}/> Mandatory safety and financial evidence checks are always on.</div>
      <section className="panel"><h2>Response caching</h2>
        <p>Reuse validated insights for unchanged financial data. Cached insights contain sensitive financial information.</p>
        <div className="meter-controls">
          <label><span><input type="checkbox" checked={settings.caching} disabled={busy}
            onChange={e=>setPrefs({...prefs,settings:{...settings,caching:e.target.checked}})}/> Reuse cached insights</span></label>
          <label>Cache expiration<select disabled={!settings.caching||busy} value={settings.cacheHours}
            onChange={e=>setPrefs({...prefs,settings:{...settings,cacheHours:Number(e.target.value)}})}>
            {Array.from({length:prefs.maximum.cacheHours},(_,i)=><option key={i} value={i+1}>{i+1} {i?'hours':'hour'}</option>)}
          </select></label>
          <button disabled={busy} onClick={()=>write(true)}>Clear cached insights</button>
        </div>
      </section>
      <section className="panel"><h2>Personal limits</h2>
        <p>Daily and monthly allowances reset in India time. Spending controls use estimated USD costs and cannot guarantee provider billing. Leave spending blank only when there is no server cap. Saving clears previous cached insights.</p>
        <p>Usage includes reserved capacity. Outstanding reservations this month · {usage.monthly.pending}</p>
        <div className="limit-fields">{keys.map(key=>{
          const cap=prefs.maximum[key], value=settings[key], money=key.endsWith('Usd')
          const bucket=key.startsWith('daily')?usage.daily:usage.monthly
          const used=money?bucket.usd:key.endsWith('Tokens')?bucket.tokens:bucket.generations
          const fmt=(v:number|string)=>money?estimatedCost(String(v)):Number(v).toLocaleString('en-IN')
          const remaining=Math.max(0,Number(value)-Number(used))
          return <div key={key}><label>{labels[key]}
            <input disabled={busy} type={money?'text':'number'} min="0" inputMode={money?'decimal':'numeric'}
              value={value??''} placeholder="No personal cap"
              onChange={e=>setPrefs({...prefs,settings:{...settings,[key]:money?(e.target.value||null):Number(e.target.value)}})}/>
          </label>
          <small>Server maximum · {cap===null?'No cap':fmt(cap)}</small>
          {value!==null && <progress aria-label={labels[key]+' progress'} max={Math.max(Number(value)||0,0.000000000001)} value={Number(used)}/>}
          <small>{fmt(used)} used · {money&&bucket.unknown?'Unknown cost pending':value===null?'Uncapped':fmt(remaining)+' remaining'}</small>
          </div>
        })}</div>
        {invalid && <p role="alert">Enter valid nonnegative limits within the server maximum.</p>}
        <button className="save-prefs" disabled={busy||invalid} onClick={()=>write(false)}>Save preferences</button>
        {message && <p role="status">{message}</p>}
      </section>
    </>}
  </div></DashboardLayout>
}
