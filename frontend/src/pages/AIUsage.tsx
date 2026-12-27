import { Link } from 'react-router'
import { useEffect, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { DashboardLayout } from '../components/DashboardLayout'
import { CustomDates } from '../components/CustomDates'
import { today, validRange } from '../components/reporting'
import { estimatedCost } from '../components/finance'
import { templates } from '../services/ai-insights.service'
import { loadUsage, type History, type Metrics } from '../services/ai-usage.service'
import { SessionExpired } from '../services/auth'
import { useAuth } from '../hooks/useAuth'
import '../styles/ai-usage.css'

const periods = {today:'Today',last_7_days:'Last 7 days',this_month:'This month',last_month:'Last month',
  last_3_months:'Last 3 months',this_year:'This year',custom:'Custom date range'}
const names:Record<string,string> = {...templates,'connection-test':'Connection Test'}
const states = ['success','superseded','pending','insufficient','rejected','provider_failure','timeout','cancelled',
  'refusal','incomplete','validation','evidence','unknown']
const label = (key:string) => names[key] ?? key.replaceAll('_',' ')
const count = (v:number|null) => v?.toLocaleString('en-IN') ?? 'Unknown'
const rate = (v:number|null) => v===null?'—':(v*100).toFixed(1)+'%'
const ms = (v:number|null) => v===null?'—':count(Math.round(v))+' ms'
const purple = '#7151d9', green = '#00896e'

function Summary({s}:{s:Metrics}) {
  const cards = [
    ['Total requests',count(s.requests),s.attempts+' provider attempts'],
    ['Total known tokens',count(s.totalTokens),s.knownUsage+' known · '+s.unknownUsage+' unknown usage'],
    ['Estimated API cost',estimatedCost(s.costUsd),s.priced+' of '+s.attempts+' attempts priced'],
    ['Success rate',rate(s.successRate),rate(s.attemptSuccessRate)+' attempt success'],
    ['Average response time',ms(s.averageMs),'P95 · '+ms(s.p95Ms)],
    ['Failed requests',count(s.failures),s.insufficient+' insufficient · '+s.rejected+' rejected · '+s.pending+' pending'],
  ]
  return <>
    <section className="meter-cards">{cards.map(([name,value,note])=><article className="panel" key={name}>
      {name}<strong>{value}</strong><small>{note}</small></article>)}</section>
    <section className="panel"><h2>Cache and safeguards</h2>
      <p>{s.hits} cache hits · {s.misses} misses · Hit rate {rate(s.hitRate??null)} · {s.paid} paid generation requests</p>
      <p>Blocked by request limits {s.rateBlocks} · Tokens {s.tokenBlocks} · Spending or unresolved usage {s.spendBlocks}</p>
      <p>Input checks {s.inputBlocks} · Output checks {s.outputBlocks} · Circuit open {s.circuitBlocks} · Outstanding reservations {s.outstanding}</p>
    </section>
    {s.costInr!==null && <p>Estimated INR cost {estimatedCost(s.costInr,'INR')} across {s.converted} attempts with exchange rates.</p>}
    {s.priced<s.attempts && <div className="meter-note">Partial cost coverage. {s.attempts-s.priced} {s.attempts-s.priced===1?'attempt lacks':'attempts lack'} usage or applicable pricing. Totals include only known amounts.</div>}
    <small>Chart gaps indicate unavailable values. Success rates use completed outcomes, excluding pending, insufficient data and rejected requests. Attempts include retries.</small>
  </>
}

function Charts({trends,features,models}:Pick<Awaited<ReturnType<typeof loadUsage>>,'trends'|'features'|'models'>) {
  const data=trends.map(t=>({...t,usd:t.costUsd===null?null:Number(t.costUsd)}))
  return <div className="meter-grid">
    <section className="panel"><h2>Known token consumption</h2>
      {!trends.some(t=>t.attempts && (t.inputTokens!==null || t.outputTokens!==null)) ? <p>No reported token counts in this period.</p> :
      <ResponsiveContainer width="100%" height={235}>
        <BarChart data={data} aria-label="Input and output tokens">
          <CartesianGrid vertical={false} stroke="#edf0f6"/><XAxis dataKey="key" minTickGap={24}/>
          <YAxis allowDecimals={false} width={55}/><Tooltip filterNull={false}/><Legend/>
          <Bar dataKey="inputTokens" name="Input" fill={purple} radius={[4,4,0,0]} isAnimationActive={false}/>
          <Bar dataKey="outputTokens" name="Output" fill={green} radius={[4,4,0,0]} isAnimationActive={false}/>
        </BarChart>
      </ResponsiveContainer>}
    </section>
    <section className="panel"><h2>Estimated API cost · USD</h2>
      {!trends.some(t=>t.priced) ? <p>No priced attempts in this period.</p> :
      <ResponsiveContainer width="100%" height={235}>
        <AreaChart data={data} aria-label="Known estimated cost trend">
          <CartesianGrid vertical={false} stroke="#edf0f6"/><XAxis dataKey="key" minTickGap={24}/>
          <YAxis width={74} tickFormatter={v=>Number(v.toPrecision(3)).toString()}/>
          <Tooltip formatter={v=>estimatedCost(String(v))}/>
          <Area dataKey="usd" name="Estimated cost" stroke={green} strokeWidth={2} fill="#bbf4e0" dot isAnimationActive={false}/>
        </AreaChart>
      </ResponsiveContainer>}
    </section>
    {[features,models].map((items,index)=>{
      const title=index?'Requested models':'Requests by feature'
      return <section className="panel" key={title}><h2>{title}</h2>
        {items.map(row=><div className="meter-bar" key={row.key}>
          <div>{label(row.key)} <b>{row.requests}</b></div>
          <meter min={0} max={Math.max(...items.map(i=>i.requests))} value={row.requests} aria-label={label(row.key)+' requests'}/>
          <small>{count(row.totalTokens)} tokens · Est. cost {estimatedCost(row.costUsd)} · {row.unknownUsage} unknown usage</small>
        </div>)}
      </section>
    })}
  </div>
}

function Requests({history,change}:{history:History;change:(page:number)=>void}) {
  const {rows,page,pageSize,total}=history
  return <section className="panel"><h2>Request history</h2>
    <div className="meter-scroll" tabIndex={0}><table><thead><tr>
      {['Date · IST','Feature','Model','Input','Output','Total','Est. USD','Duration','Status'].map(k=><th key={k}>{k}</th>)}
    </tr></thead><tbody>{rows.map(r=>{
      const sum=(key:'inputTokens'|'outputTokens'|'totalTokens')=>r.cacheHit?'0':r.attempts.length===0?'—':
        r.attempts.some(a=>a[key]===null)?'Unknown':count(r.attempts.reduce((n,a)=>n+a[key]!,0))
      return <tr key={r.id}>
        <td data-label="Date · IST">{new Date(r.createdAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'})}</td>
        <td data-label="Feature">{label(r.feature)}{r.cacheHit && ' · Cached'}{r.attempts.length>0 && <details><summary>{r.attempts.length} attempt{r.attempts.length===1?'':'s'}</summary>
          {r.attempts.map(a=><p key={a.number}>#{a.number} · {a.actualModel ?? r.model} · {label(a.status)} · {ms(a.durationMs)}
            <br/>{count(a.inputTokens)} in · {count(a.outputTokens)} out · {count(a.totalTokens)} total · {estimatedCost(a.costUsd)} estimated</p>)}
        </details>}</td>
        <td data-label="Model">{r.model ?? '—'}</td><td data-label="Input tokens">{sum('inputTokens')}</td><td data-label="Output tokens">{sum('outputTokens')}</td><td data-label="Total tokens">{sum('totalTokens')}</td>
        <td data-label="Est. USD">{r.cacheHit?'$0':r.attempts.length?estimatedCost(r.costUsd):'—'}</td><td data-label="Duration">{ms(r.durationMs)}</td>
        <td data-label="Status"><span data-state={r.status}>{r.stale?'Pending review':label(r.status)}</span></td>
      </tr>
    })}</tbody></table></div>
    <div className="meter-pages"><button disabled={page===1} onClick={()=>change(page-1)}>Previous</button>
      Page {page} of {Math.ceil(total/pageSize)}
      <button disabled={page*pageSize>=total} onClick={()=>change(page+1)}>Next</button></div>
  </section>
}

function Results({params,change}:{params:string;change:(page:number)=>void}) {
  const [data,setData]=useState<Awaited<ReturnType<typeof loadUsage>>>()
  const [failed,setFailed]=useState(false)
  const [retry,setRetry]=useState(0)
  const {verifySession}=useAuth()
  useEffect(()=>{
    const controller=new AbortController()
    loadUsage(params,controller.signal).then(result=>{if(!controller.signal.aborted)setData(result)}).catch(error=>{
      if(controller.signal.aborted)return
      if(error instanceof SessionExpired) void verifySession()
      setFailed(true)
    })
    return ()=>controller.abort()
  },[params,retry,verifySession])
  if(failed)return <div role="alert">Could not load AI usage. <button onClick={()=>{setFailed(false);setRetry(retry+1)}}>Retry</button></div>
  if(!data)return <div className="panel" role="status">Loading AI usage…</div>
  if(!data.summary.requests)return <div className="panel">No AI requests recorded for these filters.</div>
  return <><Summary s={data.summary}/><Charts {...data}/><Requests history={data.requests} change={change}/></>
}

export default function AIUsage() {
  const [filters,setFilters]=useState({period:'this_month',groupBy:'day',feature:'',model:'',status:''})
  const [dates,setDates]=useState({start:'',end:''})
  const [model,setModel]=useState('')
  const [page,setPage]=useState(1)
  const custom=filters.period==='custom'
  const params=new URLSearchParams({page:String(page)})
  for(const [key,value] of Object.entries(filters)) if(value)params.set(key,value)
  if(custom){params.set('startDate',dates.start);params.set('endDate',dates.end)}
  function select(field:keyof typeof filters,title:string,options:Record<string,string>){
    return <label>{title}<select value={filters[field]} onChange={e=>{setPage(1);setFilters({...filters,[field]:e.target.value})}}>
      {Object.entries(options).map(([key,text])=><option value={key} key={key}>{text}</option>)}</select></label>
  }
  return <DashboardLayout title="AI Usage and Costs"><div className="meter-page">
    <Link to="/ai-settings">AI Settings</Link>
    <p>Personal usage · Asia/Kolkata · Estimates may differ from provider billing.</p>
    <section className="panel meter-controls">
      {select('period','Reporting period',periods)}
      {custom && <CustomDates dates={dates} max={today()} onChange={d=>{setPage(1);setDates(d)}}/>}
      {select('groupBy','Group by',{day:'Daily',month:'Monthly'})}
      {select('feature','Feature',{'':'All features',...names})}
      <label>Requested model<input placeholder="All models" title="Enter an exact model and press Enter" value={model} onChange={e=>setModel(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
        onBlur={()=>{if(model.trim()!==filters.model){setPage(1);setFilters({...filters,model:model.trim()})}}}/></label>
      {select('status','Status',{'':'All statuses',...Object.fromEntries(states.map(k=>[k,label(k)]))})}
    </section>
    {custom&&!validRange(dates)?<p>Choose a valid date range ending today or earlier.</p>:
      <Results key={params.toString()} params={params.toString()} change={setPage}/>}
  </div></DashboardLayout>
}
