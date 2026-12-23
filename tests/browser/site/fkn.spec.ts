import { expect, type Page, test } from '@playwright/test'
import { build } from 'vite'

import type { signIn as SignIn } from '../../../src/site/fkn'
import type { Reach } from '../../../src/vault/vault'

declare const reach: Reach
declare const signIn: typeof SignIn

const look = (page: Page) => page.evaluate(() => reach((fkn) => fkn.look()).catch(({ why }) => why))

/** A page of the vault's site that has nothing but its way to FKN, against the live fkn.app. Nobody signs in here. */
test.beforeEach(async ({ page }) => {
  const built = await build({ configFile: false, logLevel: 'error', root: 'tests/browser/site/page', build: { write: false, target: 'esnext' } })
  const { output } = built as Extract<typeof built, { output: unknown }>
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css' }
  await page.route('https://vault.fkn.app/**', (route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || 'index.html'
    const file = output.find(({ fileName }) => fileName === name)
    if (!file) return route.fulfill({ status: 404 })
    return route.fulfill({ contentType: types[name.split('.').at(-1) as keyof typeof types], body: file.type === 'chunk' ? file.code : String(file.source) })
  })
  await page.goto('https://vault.fkn.app/')
})

test('FKN comes into the page with the first sync, and shows only while a person signs in', async ({ page }) => {
  const frame = page.locator('iframe[title="FKN"]')
  await expect(frame).toHaveCount(0)
  expect(await look(page)).toBe('signed out')
  await expect(frame).toHaveCount(1)
  await expect(frame).toBeHidden()

  const signedIn = page.evaluate(() => signIn())
  const card = frame.contentFrame()
  await expect(card.getByText('Connect your account')).toBeVisible()
  await expect(frame).toBeVisible()
  // FKN takes no press in the first moment of its card
  await expect(async () => {
    await card.getByRole('button', { name: 'Dismiss' }).click({ timeout: 1_000 })
    await expect(frame).toBeHidden({ timeout: 1_000 })
  }).toPass()
  expect(await signedIn).toBe(false)
})

test('a library that does not come is FKN that does not answer, and later it comes', async ({ page }) => {
  await page.route('**/assets/calls*', (route) => route.abort(), { times: 1 })
  expect(await look(page)).toBe('silent')
  expect(await look(page)).toBe('signed out')
})

test('a first sync without a network is not the last one', async ({ page }) => {
  await page.clock.install()
  let gone = true
  let asked = 0
  await page.route('https://fkn.app/**', (route) => {
    asked += 1
    return gone ? route.abort() : route.fallback()
  })
  const first = look(page)
  // the library loads its frame four times by itself, and after that only for somebody who asks
  for (let times = 1; times <= 4; times += 1) {
    // the clock turns again only after the request that the last turn brought: a load that is cut off before that never asks. Firefox needs two turns once
    await expect(async () => {
      if (times > 1) await page.clock.fastForward(90_000)
      await expect.poll(() => asked, { timeout: 2_000 }).toBe(times)
    }).toPass()
  }
  await page.clock.fastForward(90_000)
  expect(await first).toBe('silent')
  gone = false
  expect(await look(page)).toBe('signed out')
})
