import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/page-agent',
  fullyParallel: false,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 900 },
  },
})
