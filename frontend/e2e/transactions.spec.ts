import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { resolve } from 'node:path'
import type { IncomingMessage, Server } from 'node:http'

const express = createRequire(resolve('../backend/package.json'))('express')
const root = resolve('node_modules/auth-site')
let ui: Server

test.beforeAll(async () => {
  ui = express().use(express.static(root))
    .use((_req: IncomingMessage, res: { sendFile(file: string, options: { root: string }): void }) => res.sendFile('index.html', { root }))
    .listen(15173, '127.0.0.1')
  await once(ui, 'listening')
})

test.afterAll(async () => {
  ui?.close()
})



test('transactions require a session', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ status: 401, json: {} }))
  await page.goto('/transactions')
  await expect(page).toHaveURL(/\/login$/)
})

test('dashboard and transaction controls work with keyboard and narrow screens', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    status: 'success', data: { user: { id: 'member', fullName: 'Test Member', email: 'member@example.test' } },
  } }))
  await page.route('**/api/dashboard?*', route => route.fulfill({ status: 503, json: {} }))
  await page.route('**/api/categories?*', route => route.fulfill({ json: { status: 'success', data: { categories: [] } } }))
  await page.route('**/api/transactions**', route => route.fulfill({ json: { status: 'success', data: {
    month: new URL(route.request().url()).searchParams.get('month'), transactions: [], pagination: { currentPage: 1, pageSize: 10, totalRecords: 0, totalPages: 0, hasPreviousPage: false, hasNextPage: false },
    currency: 'INR', totalIncome: '0.00', totalExpenses: '0.00', netCashFlow: '0.00', transactionCount: 0,
  } } }))
  await page.goto('/dashboard')
  const add = page.getByRole('button', { name: 'Add Transaction' }).first()
  await add.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Add Transaction' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Expense')).toBeChecked()
  await expect(dialog.getByText('Save Transaction')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(add).toBeFocused()
  const link = page.getByRole('link', { name: 'Transactions' })
  await link.click()
  await expect(link).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('₹0', { exact: true })).toHaveCount(3)
  await expect(page.getByText('0', { exact: true })).toBeVisible()
  await expect(page.getByText('No transactions recorded')).toBeVisible()
  await page.getByLabel('Search transactions').fill('query')
  await expect(page.getByText('No matching transactions')).toBeVisible()
  await page.getByText('Clear filters').click()
  for (const width of [1280, 768, 320]) {
    await page.setViewportSize({ width, height: 650 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await add.click()
    await expect(dialog).toBeVisible()
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await dialog.getByText('Cancel').click()
    await expect(add).toBeFocused()
  }
})
