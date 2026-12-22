import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from '@playwright/test'

/** The built extension in a fresh Chromium profile. */
export const openChromium = async ({ build = 'build/chrome', args = [] as string[] } = {}) => {
  const profile = await mkdtemp(join(tmpdir(), 'vault-'))
  const extension = resolve(build)
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    hasTouch: true,
    args: ['--mute-audio', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, ...args],
  })
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  return {
    context,
    page: async (name: string) => {
      const page = await context.newPage()
      await page.goto(new URL(name, worker.url()).href)
      return page
    },
    /** Every document that is open, in tabs, windows and frames. `press` is a real press on the button with that name. */
    documents: async () =>
      context.pages().flatMap((page) => page.frames()).map((frame) => ({
        url: frame.url(),
        evaluate: (expression: string): Promise<any> => frame.evaluate(expression),
        press: (name: string) => frame.getByRole('button', { name, exact: true }).click(),
      })),
    close: async () => {
      await context.close()
      await rm(profile, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}
