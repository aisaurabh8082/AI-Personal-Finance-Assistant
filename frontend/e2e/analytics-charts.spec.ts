import { test, expect } from '@playwright/test'

test('analytics charts follow the filter, preserve gaps and fit small screens', async ({ page }) => {
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    const period = url.searchParams.get('period')
    const monthly = period === 'last_3_months'
    const empty = period === 'last_month'
    const income = empty || period === 'this_year' ? '0.00' : '100.00'
    const expenses = empty || monthly ? '0.00' : '120.00'
    const netSavings = empty ? '0.00' : monthly ? '100.00' : income === '0.00' ? '-120.00' : '-20.00'
    const savingsRate = income === '0.00' ? null : monthly ? 100 : -20
    const cashFlow = [monthly ? '2025-01' : '2025-01-01', monthly ? '2025-02' : '2025-01-02'].map((periodKey,i) =>
      ({ periodKey, income:i?'0.00':income, expenses:i?'0.00':expenses, netSavings:i?'0.00':netSavings, transactionCount:i||empty?0:2 }))
    const data = url.pathname === '/api/auth/me' ? { user:{ id:'test', fullName:'Chart Tester', email:'chart@example.org' } }
      : url.pathname === '/api/analytics' ? {
        currency:'INR', period:{start:'2025-01-01',end:'2025-01-03',label:period,partial:false,months:1},
        comparisonPeriod:null,comparison:null,categories:[],cashFlow,
        savings:cashFlow.map((row,i)=>({...row,cumulativeNetSavings:netSavings,savingsRate:i?null:savingsRate})),
        summary:{totalIncome:income,totalExpenses:expenses,netSavings,savingsRate,expenseToIncomeRatio:monthly?0:null,
          averageMonthlyIncome:income,averageMonthlyExpenses:expenses,incomeTransactionCount:1,expenseTransactionCount:1,
          totalTransactionCount:empty?0:2,averageBasisMonths:1}
      } : {}
    await route.fulfill({json:{status:'success',data}})
  })
  await page.goto('/analytics')
  const grid = page.locator('.trend-grid')
  await expect(grid).toContainText('-20%')
  await expect(grid.locator('.recharts-area-curve')).toHaveAttribute('d', /^M[\d.]+,([\d.]+)L[\d.]+,\1$/)
  await expect(grid.locator('.recharts-bar-rectangle path').first()).toBeVisible()
  for (const [width,height] of [[1440,900],[768,1024],[390,844]]) {
    await page.setViewportSize({width,height})
    const boxes = await grid.locator('article').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect()))
    expect(boxes[0].top === boxes[1].top).toBe(width > 760)
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  const select = page.getByRole('combobox',{name:/Date range/i})
  await select.selectOption({label:'Last 3 months'})
  await expect(grid).toContainText('Savings 100%')
  await select.selectOption({label:'This year'})
  await expect(grid).toContainText('N/A')
  await expect(grid.locator('.trend-track')).toHaveCount(0)
  await select.selectOption({label:'Last month'})
  await expect(page.getByText('No transactions recorded for this period.')).toBeVisible()
  await select.selectOption({label:'Custom date range'})
  await page.getByLabel('Start date').fill('2025-01-01')
  await page.getByLabel('End date').fill('2025-01-02')
  await expect(grid).toContainText('-20%')
})
