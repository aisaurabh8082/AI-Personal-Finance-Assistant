import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    baseURL: 'http://127.0.0.1:15173',
    trace: 'retain-on-failure', video: 'off', screenshot: 'only-on-failure',
  },
})
