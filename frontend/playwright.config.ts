import { defineConfig } from '@playwright/test'

const baseURL = process.env.GHOSTKEY_E2E_URL ?? 'http://127.0.0.1:8791'
export default defineConfig({
  testDir: './e2e', workers: 1, timeout: 45_000,
  use: { baseURL, channel: 'chrome', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
})
