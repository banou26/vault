// Walks through every screen in both themes, checks each with axe, and leaves a picture of each in test-results/pictures
import { type BrowserContextOptions, expect, type Page, test } from '@playwright/test'
import axe from 'axe-core'

import { fill, PASSWORD, press } from './hands'
import { LOGINS } from './logins'

const [SITE, SCREENS] = ['http://localhost:4569', 'http://localhost:4570']

/** For what is hard on a layout. */
const LONG = {
  name: 'The Society of Friends of the Botanical Garden and of its Tropical Houses',
  username: 'ada.augusta.byron.countess.of.lovelace@friends-of-the-botanical-garden.example',
  password: `${'aB3!xYz9'.repeat(25)}`,
  'site https://members.friends-of-the-botanical-garden.example/a/very/long/way/to/the/front/door?from=the-street': true,
}
const CSV = `name,url,username,password\n${Object.values(LOGINS).filter(({ password }) => password).map(({ name, username, password, ...more }) => [name, Object.keys(more).find((field) => field.startsWith('site '))!.slice(5), username, password].map((cell) => JSON.stringify(cell)).join(',')).join('\n')}`

const formats: Record<string, BrowserContextOptions> = {
  popup: { viewport: { width: 360, height: 560 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  website: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
}

const walk = (format: string, name: string, way: (page: Page, look: (screen: string) => Promise<void>) => Promise<void>) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${format}, ${name}, ${colorScheme}`, async ({ browser }) => {
      test.setTimeout(120_000)
      const context = await browser.newContext({ ...formats[format], colorScheme })
      const page = await context.newPage()
      const said: string[] = []
      page.on('console', (message) => message.type() === 'error' && said.push(message.text()))
      page.on('pageerror', (error) => said.push(String(error)))
      await way(page, async (screen) => {
        await page.screenshot({ path: `test-results/pictures/${format}-${screen}-${colorScheme}.png` })
        await page.evaluate(axe.source)
        const { violations } = await page.evaluate(() => axe.run())
        expect.soft(violations.map(({ id, nodes }) => [id, ...nodes.map(({ html, any }) => `${html} ${any[0]?.message ?? ''}`)]), screen).toEqual([])
        const wide = await page.evaluate(() => [...document.querySelectorAll('*')].filter((one) => one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).overflowX === 'auto').map((one) => one.outerHTML.slice(0, 80)))
        expect.soft(wide, `${screen} scrolls sideways`).toEqual([])
      })
      expect(said).toEqual([])
      await context.close()
    })
  }
}

for (const format of ['phone', 'website']) {
  walk(format, 'from the first visit to the list', async (page, look) => {
    await page.goto(SITE)
    await look('01-start')
    await press(page, 'Create a vault')
    await look('02-create')
    await fill(page, 'Main password', 'too short')
    await press(page, 'Create')
    await expect(page.getByRole('alert')).toHaveText('At least 12 characters')
    await look('03-create-refused')
    await press(page, 'Suggest')
    await look('04-create-suggested')
    await fill(page, 'Main password', PASSWORD)
    await fill(page, 'Again', PASSWORD)
    await press(page, 'Create')
    await expect(page.getByRole('heading', { name: 'Sync' })).toBeVisible()
    await look('05-sync')
    await press(page, 'Not now')
    await look('06-list-empty')
    await press(page, 'Import')
    await look('07-import')
    await page.locator('input[type=file]').setInputFiles({ name: 'logins.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) })
    await expect(page.getByText('13 logins')).toBeVisible()
    await look('08-import-found')
    await press(page, 'Import')
    await expect(page.getByText('Now delete the file')).toBeVisible()
    await look('09-import-done')
    await press(page, 'Done')
    await look('10-list')
    await press(page, 'Settings')
    await look('11-settings')
    await press(page, 'Back')
    await page.getByRole('searchbox').fill('mail')
    await look('12-search')
    await page.getByRole('searchbox').fill('zebra')
    await look('13-search-nothing')
    await page.getByRole('searchbox').fill('')
    await press(page, 'New login')
    await look('14-new')
    await fill(page, 'Name', 'Bakery')
    await fill(page, 'Username', 'ada')
    await fill(page, 'Website', 'bakery.example')
    await press(page, '+ Code')
    await fill(page, 'Code', 'GEZDGNBVGY3TQOJQ')
    await press(page, '+ Note')
    await fill(page, 'Note', 'Closed on Mondays.\nAsk for the rye.')
    await press(page, '+ Line')
    await page.getByLabel('Name', { exact: true }).last().fill('PIN')
    await fill(page, 'Value', '9317')
    await page.getByLabel('Hidden').check()
    await look('15-new-filled')
    await press(page, 'Save')
    await expect(page.getByText(/^\d{3} \d{3}$/)).toBeVisible()
    await look('16-login')
    await press(page, 'Edit')
    await press(page, 'New')
    await press(page, 'Save')
    await press(page, 'Show Password')
    await page.getByText('Earlier').click()
    await look('17-login-shown')
    await press(page, 'Delete')
    await expect(page.getByRole('searchbox')).toBeVisible()
    await press(page, 'Settings')
    await press(page, 'Deleted 1')
    await look('18-deleted')
    await press(page, 'Erase Bakery')
    await look('19-erase')
    await press(page, 'Cancel')
    await press(page, 'Back')
    await press(page, 'Main password')
    await look('20-main-password')
    await press(page, 'Back')
    await press(page, 'Export')
    await look('21-export')
    await press(page, 'Cancel')
    await press(page, 'Remove from this device')
    await look('22-remove')
    await press(page, 'Cancel')
    await page.reload()
    await look('23-unlock')
    await fill(page, 'Main password', 'not this one')
    await press(page, 'Unlock')
    await expect(page.getByRole('alert')).toContainText('Wrong password')
    await look('24-unlock-refused')
  })

  walk(format, 'ways to open a vault', async (page, look) => {
    await page.goto(SITE)
    await press(page, 'Open my vault')
    await look('30-open')
    await page.locator('input[type=file]').setInputFiles('docs/example.vault')
    await expect(page.getByLabel('Main password')).toBeFocused()
    await look('31-open-backup')
    await page.goto(`${SITE}/?`)
    await press(page, 'Create a vault')
    await fill(page, 'Main password', PASSWORD)
    await fill(page, 'Again', PASSWORD)
    await press(page, 'Create')
    await expect(page.getByRole('heading', { name: 'Sync' })).toBeVisible()
    await page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((done) => { indexedDB.open('vault').onsuccess = ({ target }) => done((target as IDBOpenDBRequest).result) })
      const kept = database.transaction('kept', 'readwrite').objectStore('kept')
      kept.get('kept').onsuccess = ({ target }) => kept.put({ ...(target as IDBRequest).result, sum: 'another' }, 'kept')
    })
    await page.reload()
    await look('32-damaged')
  })

  walk(format, 'what is long', async (page, look) => {
    await page.goto(`${SCREENS}/`)
    await page.evaluate(async ({ password, logins }) => {
      await standIn.vault.create(password)
      await standIn.vault.add(logins)
    }, { password: PASSWORD, logins: { ...LOGINS, long: LONG } })
    await page.goto(`${SCREENS}/`)
    await page.getByRole('searchbox').fill('society')
    await look('40-list-long')
    await page.goto(`${SCREENS}/#login/long`)
    await page.getByRole('button', { name: 'Show Password' }).click()
    await look('41-login-long')
    await press(page, 'Edit')
    await look('42-edit-long')
  })
}

test('an iPhone outside of its Home Screen', async ({ browser }) => {
  const context = await browser.newContext(formats.phone)
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: false })
    CSS.supports = (name: string) => name === '-webkit-touch-callout'
  })
  const page = await context.newPage()
  await page.goto(SITE)
  await expect(page.locator('body')).toHaveText('VaultAdd to Home Screen')
  await page.screenshot({ path: 'test-results/pictures/phone-00-iphone-light.png' })
  await context.close()
})

const begin = async (page: Page, query: string) => {
  await page.goto(`${SCREENS}/?${query}`)
  await page.evaluate(async ({ password, logins }) => {
    await standIn.vault.create(password)
    await standIn.vault.add(logins)
  }, { password: PASSWORD, logins: LOGINS })
  await page.goto(`${SCREENS}/?${query}`)
}

walk('popup', 'all of it', async (page, look) => {
  await page.goto(`${SCREENS}/?popup`)
  await look('start')
  await begin(page, 'popup')
  await look('list')
  await page.keyboard.press('ArrowDown')
  await look('list-arrow')
  await page.getByRole('searchbox').fill('mail')
  await look('search')
  await page.goto(`${SCREENS}/?popup&kinds=`)
  await look('list-no-sign-in')
  await page.goto(`${SCREENS}/?popup&page=https://weather.example`)
  await look('list-other-site')
  await page.goto(`${SCREENS}/?popup#login/shop`)
  await expect(page.getByText(/^\d{3} \d{3}$/)).toBeVisible()
  await look('login')
  await press(page, 'Edit')
  await look('edit')
  await press(page, 'Cancel')
  await press(page, 'Back')
  await press(page, 'New login')
  await look('new')
  await press(page, 'Cancel')
  await page.goto(`${SCREENS}/?popup&offer`)
  await look('offer')
  await page.goto(`${SCREENS}/?popup&offer=shop`)
  await look('offer-update')
  await page.evaluate(() => standIn.vault.lock())
  await page.goto(`${SCREENS}/?popup`)
  await look('unlock')
})

walk('website', "the extension's tab", async (page, look) => {
  await begin(page, 'tab')
  await page.goto(`${SCREENS}/?tab#ready`)
  await expect(page.getByText('Pin Vault')).toBeVisible()
  await look('50-tab-ready')
  await page.goto(`${SCREENS}/?tab#settings`)
  await expect(page.getByText('Offer to save')).toBeVisible()
  await look('51-tab-settings')
  await page.goto(`${SCREENS}/?tab#sync`)
  await press(page, 'Sign in to FKN')
  await expect(page.getByRole('button', { name: 'Sync with Ben' })).toBeEnabled()
  await look('52-tab-sync-empty')
  await press(page, 'Sync with Ben')
  await expect(page.getByRole('button', { name: 'Done' })).toBeVisible()
  await look('53-tab-sync-done')
  await press(page, 'Done')
  await expect(page.getByText('Synced')).toBeVisible()
  await look('54-tab-list-synced')
  await page.evaluate(async (password) => {
    const other = standIn.computer()
    await other.create('another main password')
    for (const name of ['Bakery', 'Swimming pool', 'Tax office']) await other.set(name, { name, password })
    standIn.mine.put((await other.backup())!)
  }, PASSWORD)
  await page.goto(`${SCREENS}/?tab#other`)
  await expect(page.getByLabel('Its main password')).toBeFocused()
  await look('55-tab-other')
  await fill(page, 'Its main password', 'another main password')
  await press(page, 'Open')
  await expect(page.getByText('3 logins')).toBeVisible()
  await look('56-tab-other-found')
  await press(page, 'Replace it')
  await look('57-tab-other-replace')
})
