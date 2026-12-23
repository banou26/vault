import { expect, type Page } from '@playwright/test'

import { add, begin, field, names, press, standInPasskey, test, type Touch, unlock } from '../hands'

const SHOP = { Name: 'Shop', Username: 'ada', Password: 't7kQ2xRm9VbL!', Website: 'shop.example' }
const passkey = (page: Page) => page.getByRole('switch', { name: 'Unlock with a passkey' })
const use = (page: Page) => page.getByRole('button', { name: 'Use a passkey' })
const touch = (page: Page, how: Touch) => page.evaluate((how) => void (globalThis.touch = how), how)

const beginAtSettings = async (page: Page) => {
  await begin(page)
  await add(page, SHOP)
  await press(page, 'Back')
  await press(page, 'Settings')
  await expect(passkey(page)).not.toBeChecked()
}

test('a passkey opens the vault each time, with the main password beside it, until it is switched off', async ({ page, browserName }) => {
  // one of Chromium's own, and the stand-in where a browser has none for tests
  if (browserName === 'chromium') {
    const devtools = await page.context().newCDPSession(page)
    await devtools.send('WebAuthn.enable')
    const options = { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'usb', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasHmacSecret: true } as const
    await devtools.send('WebAuthn.addVirtualAuthenticator', { options })
  } else await page.addInitScript(standInPasskey, 'fine' as const)
  await beginAtSettings(page)
  await passkey(page).click()
  await expect(passkey(page)).toBeChecked()

  for (let times = 0; times < 3; times += 1) {
    await page.reload()
    await use(page).click()
    await expect(passkey(page), 'each answer is good for one time').toBeChecked()
  }
  await press(page, 'Back')
  await expect(names(page)).toHaveText(['Shop'])
  await page.reload()
  await unlock(page)
  await expect(names(page)).toHaveText(['Shop'])
  await press(page, 'Settings')
  await passkey(page).click()
  await expect(passkey(page)).not.toBeChecked()
  await page.reload()
  await expect(field(page, 'Main password')).toBeFocused()
  await expect(use(page)).toHaveCount(0)
})

test('whoever says no is where they were, without a word', async ({ page }) => {
  const sayNo = async (press: () => Promise<void>) => {
    await touch(page, 'cancelled')
    await press()
    await expect.poll(() => page.evaluate(() => refused)).toBe(1)
    await page.waitForTimeout(200)
    expect((await page.getByRole('alert').allInnerTexts()).join('')).toBe('')
    await touch(page, 'fine')
  }
  await page.addInitScript(standInPasskey, 'fine' as const)
  await beginAtSettings(page)
  await sayNo(() => passkey(page).click())
  await expect(passkey(page)).not.toBeChecked()
  await passkey(page).click()
  await expect(passkey(page)).toBeChecked()
  await page.reload()
  await sayNo(() => use(page).click())
  await use(page).click()
  await expect(passkey(page)).toBeChecked()
})

test('a passkey that gives no answer is refused, and leaves nothing behind', async ({ page }) => {
  await page.addInitScript(standInPasskey, 'fine' as const)
  await beginAtSettings(page)
  for (const how of ['without answers', 'only made'] as const) {
    await touch(page, how)
    await passkey(page).click()
    await expect(page.getByRole('alert')).toHaveText('This passkey cannot open the vault. Try another one.')
    await expect(passkey(page)).not.toBeChecked()
    await touch(page, 'fine')
    await passkey(page).click()
    await expect(passkey(page)).toBeChecked()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await passkey(page).click()
    await expect(passkey(page)).not.toBeChecked()
  }
  await passkey(page).click()
  await expect(passkey(page)).toBeChecked()
  await press(page, 'Remove from this device')
  await press(page, 'Remove')
  await expect(page.getByRole('button', { name: 'Create a vault' })).toBeVisible()
  expect(await page.evaluate(() => new Set(forgotten).size), 'each one that opens nothing').toBe(5)
})
