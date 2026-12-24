import { dashboardFixture } from '../../backend/tests/dashboard-fixture'
import { expect, test, type Page } from '@playwright/test'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { resolve } from 'node:path'
import type { IncomingMessage, Server } from 'node:http'

const backend = createRequire(resolve('../backend/package.json'))
backend('./tests/guard.cjs')
const app = backend('./dist/app').default
const { prisma } = backend('./dist/config/prisma')
const express = backend('express')
const root = resolve('node_modules/auth-site')
let api: Server
let ui: Server

test.beforeAll(async () => {
  api = app.listen(15000, '127.0.0.1')
  await once(api, 'listening')
  ui = express().use(express.static(root))
    .use((_req: IncomingMessage, res: { sendFile(file: string, options: { root: string }): void }) => res.sendFile('index.html', { root }))
    .listen(15173, '127.0.0.1')
  await once(ui, 'listening')
})

test.afterAll(async () => {
  ui?.close()
  api?.close()
  await prisma.$disconnect()
})

async function registerAndLogin(page: Page) {
  const email = randomUUID() + '@example.test'
  const password = '  ' + randomUUID() + '  '
  await page.goto('/login')
  await page.getByRole('link', { name: 'Create Account' }).click()
  await page.getByLabel('Full name').fill('Browser Tester')
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel(/Mobile number/).fill('9876543210')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm password', { exact: true }).fill(password)
  await page.getByRole('checkbox').press('Space')
  await page.getByRole('button', { name: 'Create Account' }).click()
  await expect(page.getByText(/Account created/)).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByText(/Good (morning|afternoon|evening), Browser!/)).toBeVisible()
  await expect(page.getByText('BT', { exact: true })).toBeVisible()
  const profile = page.getByRole('button', { name: 'Profile for Browser Tester' })
  await profile.click()
  await expect(page.locator('.dropdown').getByText(email)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(profile).toBeFocused()
  return email
}

test('guest cannot access dashboard or see protected content', async ({ page }) => {
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByText('Welcome back')).toBeVisible()
  await expect(page.getByText('Logout')).toHaveCount(0)
})

test('registration, cookie persistence, guest routes and logout', async ({ page, context }) => {
  const email = await registerAndLogin(page)
  const cookie = (await context.cookies()).find(c => c.name === 'accessToken')
  expect(cookie?.httpOnly).toBe(true)
  expect(cookie?.sameSite).toBe('Lax')
  expect(await page.evaluate(() => {
    const jwt = /eyJ[\w-]+\.[\w-]+\.[\w-]+/
    return !document.cookie.includes('accessToken') &&
      [localStorage, sessionStorage].every(store => !jwt.test(JSON.stringify(store)))
  })).toBe(true)
  const forged = await context.request.post('http://127.0.0.1:15000/api/auth/logout', {
    headers: { Origin: 'https://untrusted.example' }, data: {},
  })
  expect(forged.status()).toBe(403)
  await page.reload()
  await expect(page.getByText(email)).toBeVisible()
  for (const path of ['/login', '/register', '/']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/dashboard$/)
    await expect(page.getByText(email)).toBeVisible()
  }
  await page.getByRole('button', { name: 'Logout' }).click()
  await expect(page).toHaveURL(/\/login$/)
  expect((await context.cookies()).some(c => c.name === 'accessToken')).toBe(false)
  expect((await context.request.get('http://127.0.0.1:15000/api/auth/me')).status()).toBe(401)
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login$/)
})

test('an expired signed JWT triggers a single guest transition on focus', async ({ page, context }) => {
  const email = await registerAndLogin(page)
  const { id } = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } })
  const { config } = backend('./dist/config/env')
  const value = backend('jsonwebtoken').sign({ sub: id, exp: 1 }, config.jwtSecret, {
    algorithm: 'HS256', issuer: config.jwtIssuer, audience: config.jwtAudience,
  })
  await context.addCookies([{ name: 'accessToken', value, url: 'http://127.0.0.1:15000',
    httpOnly: true, sameSite: 'Lax' }])
  const denied = page.waitForResponse(r => r.url().endsWith('/auth/me') && r.status() === 401)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await denied
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByText(/session has ended/)).toBeVisible()
  await expect(page.getByText(email)).toHaveCount(0)
})

test('mobile login, registration and dashboard fit without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const fits = async () => expect(await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.goto('/register')
  await page.getByRole('link', { name: 'Sign In' }).waitFor()
  await fits()
  await page.getByRole('link', { name: 'Sign In' }).click()
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()
  await fits()
  await registerAndLogin(page)
  await fits()
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible()
})

test('isolated financial records render across desktop, tablet and mobile', async ({ page }) => {
  const email = await registerAndLogin(page)
  await expect(page.getByText('No transactions yet')).toBeVisible()
  const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } })
  const { id: categoryId } = await prisma.category.create({
    data: { userId, name: 'Archived travel', type: 'EXPENSE', isArchived: true, color: '#123456' },
  })
  await prisma.transaction.create({ data: {
    userId, categoryId, type: 'EXPENSE', description: 'Train ticket',
    amount: '123456.78', transactionDate: new Date('2024-02-29'),
  } })
  await page.getByLabel('Dashboard month').fill('2024-02')
  await expect(page.getByText('Train ticket')).toBeVisible()
  await expect(page.getByText('-₹1,23,456.78')).toBeVisible()
  await expect(page.getByText('100.00%')).toBeVisible()
  await expect(page.locator('.flow .recharts-bar-rectangle path').first()).toBeVisible()
  await expect(page.locator('.ring path[fill="#123456"]').first()).toBeVisible()
  await page.locator('.flow .recharts-bar-rectangle path').last().hover()
  await expect(page.locator('.flow .recharts-tooltip-wrapper')).toContainText('₹1,23,456.78')
  for (const width of [1440, 820, 360]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(page.getByRole('table')).toBeVisible()
    await expect(page.locator('.flow .recharts-surface').first()).toBeVisible()
    await expect(page.locator('.ring path[fill="#123456"]').first()).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.getByLabel('Previous month').click()
  await expect(page.getByText('No transactions yet')).toBeVisible()
  await expect(page.getByText('-₹1,23,456.78')).toBeVisible()
})

test.describe('financial dashboard verification', () => {
  test.use({ timezoneId: 'America/Los_Angeles' })

  test('monthly fixtures, API recovery, calendar dates and logout', async ({ page }) => {
    const email = await registerAndLogin(page)
    await expect(page.getByText('No transactions yet')).toBeVisible()
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } })
    await dashboardFixture(prisma, id)
    const month = page.getByLabel('Dashboard month')
    const cards = page.locator('.metrics')
    const table = page.getByRole('table')
    await month.fill('2026-11')
    await expect(cards).toContainText('77.27%')
    await expect(cards).toContainText('₹1,70,000')
    await expect(cards).toContainText('₹1,10,000')
    await expect(cards).toContainText('₹25,000')
    await expect(table.locator('tbody tr')).toHaveCount(3)
    await expect(table).toContainText('30 Nov 2026')
    await page.getByLabel('Next month').click()
    await expect(month).toHaveValue('2026-12')
    await expect(cards).toContainText('70.83%')
    await expect(cards).toContainText('₹1,70,000')
    await expect(cards).toContainText('₹1,20,000')
    await expect(cards).toContainText('₹35,000')
    await expect(table.locator('tbody tr')).toHaveCount(5)
    await expect(table).toContainText('31 Dec 2026')
    await expect(table).toContainText('1 Dec 2026')
    await expect(page.locator('.spending')).toContainText('Transport')
    await expect(page.locator('.spending')).toContainText('42.86%')
    await expect(page.getByText('No budget set')).toBeVisible()
    await page.route('**/api/dashboard?*', route => route.abort(), { times: 1 })
    await page.getByLabel('Refresh dashboard').click()
    await expect(page.getByRole('alert')).toContainText('Check your connection')
    await expect(cards).toHaveCount(0)
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(cards).toContainText('70.83%')
    await page.getByRole('button', { name: 'Logout' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await page.goBack()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByText('₹1,70,000')).toHaveCount(0)
  })
})
