import { expect,test,type Page } from '@playwright/test'


export function workflows(backend:NodeRequire,login:(page:Page)=>Promise<string>){
  const {config,readOpenAIConfig}=backend('./dist/config/env')
  const {prisma}=backend('./dist/config/prisma')
  const {syntheticPrice,mockProvider}=backend('./tests/evaluation/mock.cjs')
  const {policy}=backend('./dist/services/ai/controls/settings')
  const {currentDate}=backend('./dist/utils/month')
  const url='http://127.0.0.1:15000/api/'
  let mock:ReturnType<typeof mockProvider>
  async function write(page:Page,path:string,data:object){
    const res=await page.request.post(url+path,{data,headers:{Origin:'http://127.0.0.1:15173'}})
    expect(res.ok(),path+' status '+res.status()).toBeTruthy()
  }
  async function setup(page:Page,income='1000.00'){
    const email=await login(page)
    const user=await prisma.user.findUniqueOrThrow({where:{email}})
    const entry=async(type:string,amount:string)=>{
      const c=await prisma.category.findFirstOrThrow({where:{userId:user.id,type}})
      await write(page,'transactions',{categoryId:c.id,type,amount,description:'Synthetic item',transactionDate:currentDate()})
    }
    await entry('INCOME',income)
    await entry('EXPENSE','250.00')
    await page.goto('/ai-insights')
    await expect(page.getByText('Generate AI Insights',{exact:true})).toBeEnabled()
    return {entry,id:user.id}
  }
  async function generate(page:Page,cached=false){
    const wait=page.waitForResponse(r=>r.url().endsWith('/insights/generate'))
    await page.getByRole('button',{name:'Generate AI Insights',exact:true}).click()
    expect((await wait).status()).toBe(200)
    await expect(page.getByText(cached?'Cached result':'Fresh AI generation')).toBeVisible()
  }
  test.describe('isolated AI',()=>{
    test.beforeAll(async()=>{
      config.openai=readOpenAIConfig({OPENAI_ENABLED:'true',OPENAI_MODEL:'gpt-4.1',OPENAI_API_KEY:'offline',
        OPENAI_STRUCTURED_MAX_OUTPUT_TOKENS:'2000'})
      await backend('./dist/services/ai/usage/pricing').registerPrice(syntheticPrice)
    })
    test.beforeEach(async()=>{
      await prisma.aICircuit.deleteMany()
      for(const limiter of Object.values(backend('./dist/middleware/auth-rate-limit')) as {resetKey:(key:string)=>Promise<void>}[])
        await limiter.resetKey('127.0.0.1')
      mock=mockProvider(backend('./dist/config/openai').getOpenAIClient(config.openai.settings))
    })
    test('ledger, budget, goal, evidence and usage',async({page})=>{
      await setup(page)
      await write(page,'budgets/monthly',{month:currentDate().slice(0,7),amount:'500.00'})
      await write(page,'goals',{name:'Synthetic trip',category:'TRAVEL',targetDate:'2099-01-01',targetAmount:'5000.00'})
      await write(page,'reports/preview',{period:'this_month',sections:['FINANCIAL_SUMMARY']})
      expect(mock.calls).toBe(0)
      await generate(page)
      await expect(page.locator('.ai-evidence')).toContainText('750')
      await page.getByRole('link',{name:'AI Usage',exact:true}).click()
      await expect(page.locator('.meter-cards')).toContainText('140')
      expect(mock.calls).toBe(1)
    })
    test('cache hit and transaction invalidation',async({page})=>{
      const {entry}=await setup(page)
      await generate(page)
      await generate(page,true)
      expect(mock.calls).toBe(1)
      await entry('EXPENSE','100.00')
      await generate(page)
      await expect(page.locator('.ai-evidence')).toContainText('650')
      expect(mock.calls).toBe(2)
    })
    test('lower spending cap prevents dispatch',async({page})=>{
      await setup(page)
      await page.getByText('AI Settings',{exact:true}).click()
      await page.getByLabel('Daily spending (USD)').fill('0')
      await page.getByText('Save preferences').click()
      await expect(page.getByText(/Preferences saved/)).toBeVisible()
      await page.goto('/ai-insights')
      await page.getByText('Generate AI Insights',{exact:true}).click()
      await expect(page.getByRole('alert')).toContainText('spending limit reached')
      expect(mock.calls).toBe(0)
    })
    test('sanitized provider failure, no replay and shared circuit',async({page})=>{
      await setup(page)
      const original=policy.failures
      try{
        policy.failures=1
        mock.next=()=>{throw Object.assign(Error('SYNTHETIC_PRIVATE'),{status:503})}
        await page.getByText('Generate AI Insights',{exact:true}).click()
        await expect(page.getByRole('alert')).toBeVisible()
        await expect(page.locator('body')).not.toContainText('SYNTHETIC_PRIVATE')
        await page.getByLabel('Analysis type').selectOption('SAVINGS_ANALYSIS')
        await page.getByText('Generate AI Insights',{exact:true}).click()
        await expect(page.getByRole('alert')).toContainText('provider is temporarily unavailable')
        expect(mock.calls).toBe(1)
      }finally{policy.failures=original}
    })
    test('independent sessions isolate caches, settings and history',async({page,browser})=>{
      const second=await browser.newPage({baseURL:'http://127.0.0.1:15173'})
      try{
        const a=await setup(page)
        const b=await setup(second,'800.00')
        await generate(page)
        await generate(second)
        await expect(second.locator('.ai-evidence')).toContainText('550')
        await generate(page,true)
        await expect(page.locator('.ai-evidence')).toContainText('750')
        expect(mock.calls).toBe(2)
        await page.request.patch(url+'ai/settings',{headers:{Origin:'http://127.0.0.1:15173'},data:{caching:false}})
        expect((await (await second.request.get(url+'ai/settings')).json()).data.settings.caching).toBe(true)
        expect((await (await second.request.get(url+'ai/usage/summary')).json()).data.requests).toBe(1)
        expect(await prisma.aICache.count({where:{userId:a.id}})).toBe(0)
        expect(await prisma.aICache.count({where:{userId:b.id}})).toBe(1)
      }finally{await second.close()}
    })
    test('logout protects all AI pages',async({page})=>{
      await setup(page)
      await page.getByRole('button',{name:'Logout'}).click()
      await expect(page).toHaveURL(/login$/)
      for(const route of ['/ai-settings','/ai-insights','/ai-usage']){
        await page.goto(route)
        await expect(page).toHaveURL(/login$/)
      }
      expect(mock.calls).toBe(0)
    })
  })
}

