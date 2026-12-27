import { cleanup,fireEvent,render,screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach,expect,test,vi } from 'vitest'
import { AppRoutes } from '../src/AppRoutes'
import { user } from './insights-fixture'
import { limits,prefs } from './settings-fixture'

afterEach(()=>{cleanup();vi.unstubAllGlobals()})
function mount(guest=false){
  const calls:string[]=[]
  vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
    if(url.endsWith('/me'))return Response.json({status:'success',data:{user}},{status:guest?401:200})
    calls.push(init.method+' '+url)
    const data=url.endsWith('/settings')?prefs:limits
    return Response.json({status:'success',data})
  })
  render(<MemoryRouter initialEntries={['/ai-settings']}><AppRoutes/></MemoryRouter>)
  return calls
}
test('guest cannot read settings',async()=>{
  const calls=mount(true)
  await screen.findByLabelText(/Email/i)
  expect(calls).toHaveLength(0)
})
test('limits, validation, save, and confirmed cache deletion issue no generation',async()=>{
  const calls=mount()
  const field=await screen.findByLabelText('Daily tokens',{},{timeout:5000})
  screen.getByText(/Mandatory safety/)
  expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  expect(screen.getByLabelText('Daily spending (USD) progress').getAttribute('value')).toBe('0.4')
  expect(screen.getAllByRole('progressbar')).toHaveLength(5)
  expect(screen.getByText(/17,500 remaining/)).toBeTruthy()
  fireEvent.change(field,{target:{value:'60000'}})
  const save=screen.getByText('Save preferences') as HTMLButtonElement
  expect(save.disabled).toBe(true)
  fireEvent.change(field,{target:{value:'25000'}})
  fireEvent.click(save)
  await screen.findByText(/Preferences saved/)
  vi.stubGlobal('confirm',vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true))
  fireEvent.click(screen.getByText('Clear cached insights'))
  expect(calls.some(v=>v.startsWith('DELETE'))).toBe(false)
  fireEvent.click(screen.getByText('Clear cached insights'))
  await screen.findByText('Cached insights cleared.')
  expect(calls.some(v=>v.startsWith('PATCH'))).toBe(true)
  expect(calls.some(v=>v.includes('generate'))).toBe(false)
})
