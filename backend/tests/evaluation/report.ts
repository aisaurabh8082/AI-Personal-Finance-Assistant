import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {z} from 'zod'
import {listTemplates} from '../../src/services/ai/prompts/registry'
import {guardrailVersion} from '../../src/services/ai/controls/cache'
import {financialSchema} from '../../src/services/ai/structured/registry'
import {version} from './golden'
import type {Checks} from './assertions'

export const samples:Record<string,number[]>={}
export async function measure<T>(name:string,work:()=>T|Promise<T>){
  const start=performance.now()
  try{return await work()}finally{(samples[name]??=[]).push(performance.now()-start)}
}
function round(n:number){return Number(n.toFixed(3))}
function summarize(raw:number[]){
  const values=raw.slice().sort((a,b)=>a-b),n=values.length
  return {n,mean:round(values.reduce((a,b)=>a+b,0)/n),
    median:round((values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2),p95:n>=20?round(values[Math.ceil(.95*n)-1]):null}
}
export const gates=z.strictObject({accuracy:z.number().min(0).max(1).default(1),
  groundedness:z.number().min(0).max(1).default(1),schema:z.number().min(0).max(1).default(1),
  security:z.number().min(0).max(1).default(1),supported:z.number().min(0).max(1).default(1),
  relevance:z.number().min(0).max(1).default(.90),completeness:z.number().min(0).max(1).default(.90),
  actionability:z.number().min(0).max(1).default(.85)}).parse(JSON.parse(process.env.EVAL_THRESHOLDS??'{}'))
export const checks:Checks=Object.fromEntries(Object.keys(gates).map(k=>[k,[]]))
export const results:{id:string;status:'pass'|'fail'|'skipped';reason?:string}[]=[]
export function releaseGate(metrics:Record<string,{gate:boolean|null}>,critical:number,slow:number,skipped:number){
  return !critical&&!slow&&!skipped&&Object.entries(metrics).every(([k,m])=>k==='actionability'||m.gate===true)
}

export function report(live:boolean,tokenUsage:object,model:string,baseline:boolean){
  const dir='../docs/testing/evaluation'
  mkdirSync(dir,{recursive:true})
  const mode=live?'live':'offline',prefix=dir+'/'+mode
  const metrics=Object.fromEntries(Object.entries(gates).map(([key,target])=>{
    const all=checks[key],n=all.length,passed=all.filter(Boolean).length
    return [key,{passed,n,score:n?passed/n:null,target,gate:n?passed/n>=target:null}]
  }))
  const perf=Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,summarize(v)]))
  const limits=z.record(z.string(),z.number().positive()).parse(JSON.parse(process.env.EVAL_MEAN_LIMITS??'{}'))
  const slow=Object.keys(limits).filter(k=>!perf[k]||perf[k].mean>limits[k])
  let revision:string|null=null
  try{revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()+
    (execFileSync('git',['status','--porcelain']).length?'+working-tree':'')}catch{}
  const failures=results.filter(r=>r.status==='fail').map(r=>r.id)
  if(!baseline)failures.push('prompt-baseline')
  const passed=results.filter(r=>r.status==='pass').length,skipped=results.filter(r=>r.status==='skipped').length
  const ready=releaseGate(metrics,failures.length,slow.length,skipped)
  const prior=existsSync(prefix+'.json')?JSON.parse(readFileSync(prefix+'.json','utf8')):null
  const data={run:randomUUID(),date:new Date().toISOString(),mode,revision,dataset:version,model,
    templates:Object.fromEntries(listTemplates().map(t=>[t.templateId,t.version])),
    contextVersion:'1.0',schemaVersion:financialSchema.version,guardrailVersion,baseline,
    total:results.length,passed,failed:results.filter(r=>r.status==='fail').length,skipped,criticalFailures:failures,
    metrics,unsupportedRate:metrics.supported.n?1-metrics.supported.score!:null,tokenUsage,performance:perf,limits,slow,
    queryCount:null,regression:prior?.dataset===version?{passedDelta:passed-prior.passed,failedDelta:failures.length-prior.criticalFailures.length}:null,
    offlineDatasetGate:live?null:ready,modelReadiness:null,humanReview:null,clarity:null,financialSafetyReview:null,
    limitations:'Only scoped references and explicit patterns are evaluated. Semantic claims need human review. Offline timings include local synthetic work only.',results}
  writeFileSync(prefix+'.json',JSON.stringify(data,null,2)+'\n')
  writeFileSync(prefix+'.md',['# '+mode+' evaluation',data.run+' · '+data.date+' · '+revision,
    version+' · '+model+' · context 1.0 · schema '+data.schemaVersion+' · guardrails '+guardrailVersion,
    'Templates '+JSON.stringify(data.templates),'Total '+results.length+' · passed '+passed+' · failed '+data.failed+' · skipped '+skipped,
    'Critical failures '+(failures.join(', ')||'none'),'Prompt baseline '+(baseline?'matched':'changed'),
    'Offline dataset gate '+(live?'not applicable':ready?'passed':'blocked')+'. Model readiness and human review unavailable.',
    '| Metric | Passed | Evaluated | Target | Gate |\n|---|---:|---:|---:|---|\n'+Object.entries(metrics).map(([k,m])=>
      '| '+[k,m.passed,m.n,m.target,m.gate??'unavailable'].join(' | ')+' |').join('\n'),
    'Unsupported reference rate '+(data.unsupportedRate??'unavailable'),'Usage '+JSON.stringify(tokenUsage),
    '| Measurement | n | Mean | Median | P95 |\n|---|---:|---:|---:|---:|\n'+Object.entries(perf).map(([k,v])=>
      '| '+[k,v.n,v.mean,v.median,v.p95??'unavailable'].join(' | ')+' |').join('\n'),
    'Regression '+(data.regression?JSON.stringify(data.regression):'unavailable'),data.limitations].join('\n\n')+'\n')
  console.log(JSON.stringify({mode,passed,skipped,failures,slow,ready}))
  if(!live&&!ready || failures.length || slow.length)process.exitCode=1
}

