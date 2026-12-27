import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { AppRoutes } from '../src/AppRoutes'
import { user } from './insights-fixture'
import { usageFixture } from './usage-fixture'

vi.mock('recharts',async original=>({...await original<typeof import('recharts')>(),ResponsiveContainer:()=>null}))
afterEach(()=>{cleanup();vi.unstubAllGlobals()})
function mount(read:(url:string)=>Promise<Response>,guest=false){
  vi.stubGlobal('fetch',(url:string)=>url.endsWith('/me')?
    Response.json({status:'success',data:{user}},{status:guest?401:200}):read(url))
  render(<MemoryRouter initialEntries={['/ai-usage']}><AppRoutes/></MemoryRouter>)
}
test('protected usage route',async()=>{
  const read=vi.fn()
  mount(read,true)
  await screen.findByLabelText(/Email/i)
  expect(read).not.toHaveBeenCalled()
})
test('loading, error, recovery, unknown coverage and pagination',async()=>{
  let fail=true
  mount(async url=>{
    await new Promise(resolve=>setTimeout(resolve,35))
    return fail?Response.json({},{status:500}):Response.json({data:usageFixture(url)})
  })
  await screen.findByText(/Loading AI usage/)
  await screen.findByRole('alert')
  fail=false
  fireEvent.click(screen.getByText('Retry'))
  await screen.findByText(/Partial cost coverage/)
  expect(screen.getByText('Cache and safeguards')).toBeTruthy()
  expect(screen.getByText('AI Settings')).toBeTruthy()
  expect(screen.getAllByText('Unknown').length).toBeGreaterThan(1)
  expect(screen.getByText('openai / demo-model')).toBeTruthy()
  expect(screen.getAllByText('Savings Analysis').length).toBeGreaterThan(1)
  fireEvent.click(screen.getByText('Next'))
  await screen.findByText('Page 2 of 2')
})
test('recorded zero, absent price and empty period are distinct',async()=>{
  mount(async url=>{
    const data=usageFixture(url)
    return Response.json({data:url.includes('/summary?')?{...data,totalTokens:0,costUsd:null,
      requests:url.includes('period=today')?0:1}:data})
  })
  await screen.findByText('0')
  expect(screen.getByText(/No priced attempts|Partial cost coverage/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Reporting period'),{target:{value:'today'}})
  await screen.findByText(/No AI requests/)
})

test('cache rates and reservations survive filtering without paid requests',async()=>{
  const reads:string[]=[]
  mount(async url=>{
    reads.push(url)
    const data=usageFixture(url)
    return Response.json({data:url.includes('/summary?')?{...data,hits:1,misses:2,hitRate:1/3,paid:2,outstanding:1}:data})
  })
  await screen.findByText(/Hit rate 33.3%/)
  screen.getByText(/Outstanding reservations 1/)
  fireEvent.change(screen.getByLabelText('Feature'),{target:{value:'SAVINGS_ANALYSIS'}})
  await screen.findByText(/Hit rate 33.3%/)
  expect(reads.some(url=>url.includes('feature=SAVINGS_ANALYSIS'))).toBe(true)
  expect(reads.some(url=>url.includes('generate'))).toBe(false)
})
