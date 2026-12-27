import { expect,test } from '@playwright/test'
import { user } from '../tests/insights-fixture'
import { usageFixture } from '../tests/usage-fixture'

test('usage navigation, trends, history and responsive layouts',async({page})=>{
  const calls:string[]=[]
  await page.route('**/api/**',async route=>{
    const url=route.request().url()
    calls.push(url)
    await route.fulfill({json:{status:'success',data:url.endsWith('/me')?{user}:usageFixture(url)}})
  })
  await page.goto('/ai-usage')
  await expect(page.getByRole('link',{name:'AI Usage',exact:true})).toHaveAttribute('aria-current','page')
  await expect(page.getByText('Total known tokens',{exact:false}).first()).toBeVisible()
  await expect(page.locator('.meter-grid .recharts-wrapper > svg.recharts-surface')).toHaveCount(2)
  for(const width of [1440,1024,768,390,320]){
    await page.setViewportSize({width,height:940})
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if(process.env.CAPTURE_USAGE && [1440,390].includes(width))
      await page.screenshot({path:'../docs/ai/screenshots/usage-mock-'+width+'.png',fullPage:true})
  }
  await page.getByLabel('Group by').selectOption('month')
  await page.getByLabel('Reporting period').selectOption('last_7_days')
  await page.locator('.meter-scroll summary').first().click()
  await expect(page.getByText(/#1 · demo-model/).first()).toBeVisible()
  await page.getByRole('button',{name:'Next',exact:true}).click()
  await expect(page.getByText('Page 2 of 2')).toBeVisible()
  expect(calls.some(url=>url.includes('period=last_7_days&groupBy=month'))).toBeTruthy()
  expect(calls.some(url=>url.includes('generate'))).toBeFalsy()
})
