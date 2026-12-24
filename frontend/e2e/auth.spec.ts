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
  await expect(page.getByText('Welcome, Browser Tester')).toBeVisible()
  await expect(page.getByText(email)).toBeVisible()
  await expect(page.getByText('BT', { exact: true })).toBeVisible()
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
  await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible()
})
