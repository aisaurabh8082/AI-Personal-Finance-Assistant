import './guard.cjs'
import {expect,test,vi,afterEach} from 'vitest'
import {config,readOpenAIConfig} from '../src/config/env'
import {getOpenAIClient} from '../src/config/openai'
import {prepareStructured} from '../src/services/ai/structured/service'
import {cacheIdentity,guardrailVersion} from '../src/services/ai/controls/cache'
import {loadGolden} from './evaluation/golden'
import {assess,baselines} from './evaluation/assertions'
import {checks,releaseGate} from './evaluation/report'
import approved from './evaluation/approved.json'

const old=config.openai
afterEach(()=>{config.openai=old;vi.unstubAllGlobals()})
function setup(){
  config.openai=readOpenAIConfig({OPENAI_ENABLED:'true',OPENAI_MODEL:'gpt-4.1',
    OPENAI_API_KEY:'synthetic',OPENAI_STRUCTURED_MAX_OUTPUT_TOKENS:'2000'})
}
test('SDK transport fails closed even when passed a credential',async()=>{
  setup()
  const spy=vi.fn()
  vi.stubGlobal('fetch',spy)
  await expect(getOpenAIClient(config.openai.settings!).responses.create({model:'gpt-4.1',input:'synthetic'})).rejects.toThrow()
  expect(spy).not.toHaveBeenCalled()
})
test('deliberately reviewed canonical prompts and guardrail version',()=>{
  setup()
  expect(baselines()).toEqual(approved)
  const row=loadGolden()[0]!
  expect(cacheIdentity('synthetic',row.template,'1.1.0',row.context).policy).toBe(guardrailVersion)
})
test.each(['value','period','missing','unit'])('independent oracle rejects changed %s',change=>{
  setup()
  const row=loadGolden()[0]!
  const prepared=prepareStructured({templateId:row.template,context:row.context})
  const result=prepared.finish({text:row.reply().output_text,requestId:'fixture',status:'completed',model:'gpt-4.1',provider:'openai',durationMs:0})
  const evidence=result.insights[0]!.evidence[0]!
  if(change==='value')evidence.value='990.00'
  if(change==='unit')evidence.unit='PERCENT'
  if(change==='period')evidence.scope={snapshotDate:'1999-01-01'}
  if(change==='missing')result.insights=[]
  const local=structuredClone(checks)
  assess(row,result,prepared.prepared,local)
  expect(Object.values(local).flat()).toContain(false)
})
test('unmeasured required metrics, critical issues, skips and regressions cannot pass',()=>{
  const metrics={accuracy:{gate:true},actionability:{gate:null}}
  expect(releaseGate(metrics,0,0,0)).toBe(true)
  expect(releaseGate({...metrics,accuracy:{gate:null}},0,0,0)).toBe(false)
  expect(releaseGate(metrics,1,0,0)).toBe(false)
  expect(releaseGate(metrics,0,1,0)).toBe(false)
  expect(releaseGate(metrics,0,0,1)).toBe(false)
})
