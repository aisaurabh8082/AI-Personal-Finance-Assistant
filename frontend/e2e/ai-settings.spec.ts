import { test, expect } from '@playwright/test'
import { user } from '../tests/insights-fixture'
import { prefs,limits } from '../tests/settings-fixture'
test('responsive AI controls and personal limits',async({page})=>{
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname
    const data=path.endsWith('/me')?{user}:path.endsWith('/settings')?prefs:limits
    await route.fulfill({json:{status:'success',data}})
  })
  await page.goto('/ai-settings')
  await expect(page.getByText('Save preferences')).toBeEnabled()
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:970})
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if(width!==320&&process.env.CAPTURE_SETTINGS)
      await page.screenshot({path:'../docs/ai/screenshots/settings-mock-'+width+'.png',fullPage:true})
  }
})
