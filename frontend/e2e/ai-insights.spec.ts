import { expect, test } from '@playwright/test'
import { available, generated, options, user } from '../tests/insights-fixture'

test('explicit generation, navigation, responsive layouts and local filters', async ({ page }) => {
  let posts = 0
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    const data = path.endsWith('/me') ? { user } : path.endsWith('/options') ? options
      : path.endsWith('/status') ? available : path.endsWith('/generate') ? generated : {}
    if (path.endsWith('/generate')) posts++
    await route.fulfill({ json: { status: 'success', data } })
  })
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto('/dashboard')
  await page.getByRole('link', { name: 'View AI Insights' }).click()
  await expect(page.getByRole('link', { name: 'AI Insights', exact: true })).toHaveAttribute('aria-current','page')
  const generate = page.getByRole('button', { name: 'Generate AI Insights' })
  await expect(generate).toBeEnabled()
  await page.reload()
  await expect(generate).toBeEnabled()
  await page.getByLabel('Analysis type').selectOption('SAVINGS_ANALYSIS')
  await page.getByLabel('Analysis type').selectOption('COMPREHENSIVE_INSIGHTS')
  expect(posts).toBe(0)
  const capture = async (name: string) => {
    if (process.env.CAPTURE_INSIGHTS) await page.screenshot({ path: '../docs/ai/screenshots/insights-mock-' + name + '.png', fullPage: true })
  }
  await capture('initial')
  await generate.click()
  await expect(page.getByText('Review goal allocations')).toBeVisible()
  expect(posts).toBe(1)
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 920 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if (width === 1440 || width === 390) await capture(String(width))
  }
  await page.getByRole('button', { name: 'Warnings' }).click()
  await expect(page.getByText('1 of 3 insights')).toBeVisible()
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('link', { name: 'Analytics', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Financial Analytics' }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('link', { name: 'AI Insights', exact: true }).click()
  await expect(generate).toBeEnabled()
  await expect(page.getByText('Review goal allocations')).toHaveCount(0)
  expect(posts).toBe(1)
})
