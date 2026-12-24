import { defineConfig } from '@playwright/test'

// a press is enough for a copy in a real window, but not in a headless one
const chromium = { launchOptions: { args: ['--mute-audio'] }, permissions: ['clipboard-write'] }

export default defineConfig({
  testDir: 'tests/browser',
  // GitHub gives each part a computer of its own
  workers: process.env.CI ? 4 : 2,
  timeout: 30_000,
  // whatever is saved waits for the disk, which can take seconds on a machine of GitHub
  expect: { timeout: 15_000 },
  use: { actionTimeout: 15_000, navigationTimeout: 15_000 },
  webServer: [
    { command: 'vp preview --port 4569 --strictPort', url: 'http://localhost:4569', reuseExistingServer: false },
    {
      command: 'vp build --mode screens && vp preview --mode screens --port 4570 --strictPort',
      url: 'http://localhost:4570',
      reuseExistingServer: false,
    },
  ],
  projects: [
    { name: 'build', testMatch: 'extension/setup.ts' },
    { name: 'extension', testMatch: 'extension/**/*.spec.ts', dependencies: ['build'] },
    { name: 'look', testMatch: 'look.spec.ts', use: { browserName: 'chromium', ...chromium } },
    ...(['chromium', 'firefox', 'webkit'] as const).map((browserName) => ({
      name: browserName,
      testMatch: '{site,screens}/**/*.spec.ts',
      fullyParallel: true,
      use: {
        browserName,
        baseURL: 'http://localhost:4569',
        ...(browserName === 'chromium' ? chromium : { launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } }),
      },
    })),
  ],
})
