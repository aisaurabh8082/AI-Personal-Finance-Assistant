import { expect, test } from '@playwright/test'
import { user } from '../tests/insights-fixture'

const existingId = 'c5702a2a-4990-44ab-bfaf-ed09a58dbf20'
const createdId = '7d10eb5f-b9f7-4aeb-93e6-1156cc2240a1'
const timestamp = '2026-01-02T03:04:05.000Z'
const conversations = [{
  id: existingId, title: 'Monthly budget basics', createdAt: timestamp,
  updatedAt: timestamp, lastMessageAt: timestamp,
}]
const historicalMessages = [{
  id: '857076bf-76e4-4f36-8756-b6db9cd54e28', role: 'USER', content: 'How do I make a budget?',
  status: 'COMPLETED', sequence: 1, createdAt: timestamp, updatedAt: timestamp,
}]

test('authenticated chat persists messages, requires consent, searches server history and stays responsive', async ({ page }) => {
  const requests: { path: string; search: string; method: string; body: Record<string, unknown> }[] = []
  let consented = false
  let generated = false
  await page.route('**/api/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const method = request.method()
    const rawBody = request.postData()
    const body = rawBody ? JSON.parse(rawBody) as Record<string, unknown> : {}
    requests.push({ path, search: url.search, method, body })

    if (path === '/api/auth/me') {
      return route.fulfill({ json: { status: 'success', data: { user } } })
    }
    if (path === '/api/chat/status') {
      return route.fulfill({ json: { status: 'success', data: {
        enabled: true, configured: true, available: consented,
        reason: consented ? null : 'AI_CHAT_CONSENT_REQUIRED', consented,
        consentAt: consented ? timestamp : null, historyAvailable: true,
        connectivityVerified: false, messageLimit: 2000, outputTokenLimit: 1000,
        remainingGenerations: 10,
      } } })
    }
    if (path === '/api/chat/consent' && method === 'POST') {
      consented = true
      return route.fulfill({ json: { status: 'success', data: { consented: true, consentAt: timestamp } } })
    }
    if (path === '/api/chat/conversations' && method === 'GET') {
      const search = url.searchParams.get('search')?.toLowerCase()
      const items = conversations.filter(conversation => !search || conversation.title.toLowerCase().includes(search))
      return route.fulfill({ json: { status: 'success', data: {
        items, total: items.length, page: Number(url.searchParams.get('page') ?? 1),
        pageSize: Number(url.searchParams.get('pageSize') ?? 20),
      } } })
    }
    if (path === '/api/chat/conversations' && method === 'POST') {
      const conversation = {
        id: createdId, title: String(body?.title ?? 'New conversation'),
        createdAt: timestamp, updatedAt: timestamp, lastMessageAt: null,
      }
      conversations.unshift(conversation)
      return route.fulfill({ status: 201, json: { status: 'success', data: conversation } })
    }
    if (path === `/api/chat/conversations/${existingId}` && method === 'GET') {
      return route.fulfill({ json: { status: 'success', data: conversations.find(item => item.id === existingId) } })
    }
    if (path.endsWith('/messages') && method === 'GET') {
      const items = path.includes(existingId) ? historicalMessages : []
      return route.fulfill({ json: { status: 'success', data: {
        items, total: items.length, page: 1, pageSize: 50,
      } } })
    }
    if (path.endsWith('/messages') && method === 'POST') {
      generated = true
      const input = {
        id: '32f90981-e2c7-40f6-818a-e24d791fa107', role: 'USER', content: String(body?.content),
        status: 'COMPLETED', sequence: 1, createdAt: timestamp, updatedAt: timestamp,
      }
      const answer = {
        id: '0fe8caa7-b37e-47ca-b050-b59b11991a30', role: 'ASSISTANT',
        content: 'A practical budget compares income with planned spending and savings.',
        status: 'COMPLETED', sequence: 2, createdAt: timestamp, updatedAt: timestamp,
      }
      return route.fulfill({ status: 201, json: { status: 'success', data: {
        requestId: body?.clientRequestId, idempotent: false, messages: [input, answer],
        usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 16, totalTokens: 26 },
        estimatedCostUsd: '0.000100000000000000', durationMs: 200,
      } } })
    }
    return route.fulfill({ status: 404, json: { status: 'error', code: 'CHAT_NOT_FOUND' } })
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/ai-chat')
  const input = page.getByLabel('Message AI Assistant')
  const toggle = page.getByRole('button', { name: 'Toggle conversation history' })
  await expect(input).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(generated).toBe(false)
  await page.getByRole('button', { name: /Build a budget/ }).click()
  await expect(input).toHaveValue('What are practical steps for creating a monthly budget?')
  expect(requests.some(item => item.method === 'POST' && item.path.endsWith('/messages'))).toBe(false)

  const search = page.getByLabel('Search conversations')
  await search.fill('budget')
  await expect.poll(() => requests.some(item => item.path === '/api/chat/conversations'
    && new URLSearchParams(item.search).get('search') === 'budget')).toBe(true)
  await expect(page.getByRole('button', { name: 'Monthly budget basics', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Monthly budget basics', exact: true }).click()
  await expect(page.getByText('How do I make a budget?')).toBeVisible()

  await expect(page.getByLabel(/I understand and consent/)).toBeEnabled()
  await page.getByLabel(/I understand and consent/).check()
  await expect(page.getByLabel(/I have accepted/)).toBeChecked()
  await page.getByRole('button', { name: 'New Chat' }).click()
  await input.fill('How do I build a monthly budget?')
  await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled()
  await input.press('Enter')
  await expect(page.getByText('A practical budget compares income with planned spending and savings.')).toBeVisible()
  expect(generated).toBe(true)
  const send = requests.find(item => item.method === 'POST' && item.path.endsWith('/messages'))!
  expect(send.body).toMatchObject({ content: 'How do I build a monthly budget?' })
  expect(send.body).not.toHaveProperty('userId')
  expect(requests.some(item => item.path === '/api/chat/consent' && item.method === 'POST')).toBe(true)
  if (process.env.CAPTURE_CHAT) await page.screenshot({ path: '../docs/ai/screenshots/chat-conversation.png' })

  await toggle.click()
  await expect(search).toBeHidden()
  await toggle.click()
  await page.setViewportSize({ width: 390, height: 844 })
  await toggle.click()
  await expect(search).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(toggle).toBeFocused()
  await page.getByRole('button', { name: 'New Chat' }).click()
  await expect(input).toBeVisible()
  for (const width of [1200, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 780 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})
