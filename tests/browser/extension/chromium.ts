import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from '@playwright/test'

/** The built extension in a fresh Chromium profile. `proxy` is a port, whose certificates count whoever made them. */
export const openChromium = async ({ build = 'build/chrome', proxy = 0 } = {}) => {
  const profile = await mkdtemp(join(tmpdir(), 'vault-'))
  const extension = resolve(build)
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    args: ['--mute-audio', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, ...(proxy ? [`--proxy-server=127.0.0.1:${proxy}`, '--ignore-certificate-errors'] : [])],
  })
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  return {
    context,
    page: async (name: string) => {
      const page = await context.newPage()
      await page.goto(new URL(name, worker.url()).href)
      return page
    },
    close: async () => {
      await context.close()
      await rm(profile, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}
