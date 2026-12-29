import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: /(?:ai-chat|ai-settings|ai-usage|ai-insights|analytics-charts)\.spec\.ts/,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:15176', reducedMotion: 'reduce' },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js build --outDir node_modules/insights-site && node node_modules/vite/bin/vite.js preview --outDir node_modules/insights-site --host 127.0.0.1 --port 15176 --strictPort',
    env: { VITE_API_BASE_URL: 'http://127.0.0.1:15176' },
    url: 'http://127.0.0.1:15176',
  },
})
