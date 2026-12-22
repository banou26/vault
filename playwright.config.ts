import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  workers: 2,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: { actionTimeout: 5_000, navigationTimeout: 10_000 },
  webServer: { command: 'vp preview --port 4569 --strictPort', url: 'http://localhost:4569', reuseExistingServer: false },
  projects: [
    { name: 'extension', testMatch: 'extension/**/*.spec.ts' },
    ...(['chromium', 'firefox', 'webkit'] as const).map(browserName => ({
      name: browserName,
      testMatch: 'site/**/*.spec.ts',
      use: {
        browserName,
        baseURL: 'http://localhost:4569',
        launchOptions: {
          args: browserName === 'chromium' ? ['--mute-audio'] : [],
          firefoxUserPrefs: { 'media.volume_scale': '0.0' },
        },
      },
    })),
  ],
})
