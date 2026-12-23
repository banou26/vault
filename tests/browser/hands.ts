import { expect, type Page, test as base } from '@playwright/test'

import { LOGINS } from './logins'

export const PASSWORD = 'seven small lamps in the attic'

/** Every test fails when a page says that something went wrong, also when it broke a rule of its headers. */
export const test = base.extend<{ quiet: void }>({
  quiet: [async ({ context }, use) => {
    const said: string[] = []
    await context.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', ({ violatedDirective, blockedURI }) => {
        console.error('refused', violatedDirective, blockedURI)
      })
    })
    context.on('console', (message) => message.type() === 'error' && said.push(message.text()))
    context.on('weberror', (error) => said.push(String(error.error())))
    await use()
    expect(said).toEqual([])
  }, { auto: true }],
})

export const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
export const field = (page: Page, label: string) => page.getByLabel(label, { exact: true })
export const fill = (page: Page, label: string, value: string) => field(page, label).fill(value)
export const title = (page: Page) => page.getByRole('heading', { level: 1 })
export const search = (page: Page) => page.getByRole('searchbox', { name: 'Search' })
export const names = (page: Page) => page.locator('.row b')

export const begin = async (page: Page, address = '/') => {
  await page.goto(address)
  await create(page)
}
export const create = async (page: Page) => {
  await press(page, 'Create a vault')
  await fill(page, 'Main password', PASSWORD)
  await fill(page, 'Again', PASSWORD)
  await press(page, 'Create')
  await expect(title(page)).toHaveText('Sync')
  await press(page, 'Not now')
}

/** The extension's popup or tab with a vault in it, by the stand-in in screens/. */
export const stand = async (page: Page, address: string, logins = LOGINS) => {
  // it opens the vault only after the page is loaded, and shows nothing before
  const shown = () => expect(page.locator('.app')).toBeVisible()
  await page.goto(address)
  await shown()
  await page.evaluate(async ({ password, logins }) => {
    await standIn.vault.create(password)
    await standIn.vault.add(logins)
  }, { password: PASSWORD, logins })
  await page.reload()
  await shown()
}

/** Another file is on the disk: one that is not what was written, or one of a newer version of Vault. */
export const exchange = (page: Page, by: 'damaged' | 'newer') =>
  page.evaluate(async (by) => {
    const file = new TextEncoder().encode('{"format":2}\n')
    const sum = by === 'newer' ? new Uint8Array(await crypto.subtle.digest('SHA-256', file)).toHex() : ''
    await new Promise<void>((done) => {
      indexedDB.open('vault').onsuccess = ({ target }) => {
        const kept = (target as IDBOpenDBRequest).result.transaction('kept', 'readwrite').objectStore('kept')
        kept.put({ file, sum }, 'kept').onsuccess = () => done()
      }
    })
    new BroadcastChannel('vault').postMessage(null)
  }, by)

/** The disk gives a page nothing but errors until `startDisk`, as WebKit's does when an iPhone stopped its process for it. */
export const noDisk = () => {
  const { open } = IDBFactory.prototype
  IDBFactory.prototype.open = () => {
    document.body.dataset.asked = 'yes'
    throw new DOMException('An internal error was encountered in the Indexed Database server', 'UnknownError')
  }
  addEventListener('disk', () => (IDBFactory.prototype.open = open), { once: true })
}
export const stopDisk = (page: Page) => page.evaluate(noDisk)
export const startDisk = (page: Page) => page.evaluate(() => void dispatchEvent(new Event('disk')))

export const unlock = async (page: Page, password = PASSWORD) => {
  await fill(page, 'Main password', password)
  await press(page, 'Unlock')
}

export const add = async (page: Page, login: Record<string, string>) => {
  await press(page, 'New login')
  for (const [label, value] of Object.entries(login)) await fill(page, label, value)
  await press(page, 'Save')
  await expect(title(page)).toHaveText(login.Name!)
}

/** The next main password finds no room for its 64 MiB. */
export const fillMemory = (page: Page) =>
  page.evaluate(() => {
    const { Uint32Array } = globalThis
    globalThis.Uint32Array = class { constructor() {
      globalThis.Uint32Array = Uint32Array
      throw new RangeError('Array buffer allocation failed')
    } } as unknown as typeof Uint32Array
  })

/** How many pixels of two pictures differ clearly. */
export const changed = (page: Page, ...pictures: Buffer[]) =>
  page.evaluate(async (pictures) => {
    const [one, other] = await Promise.all(pictures.map(async (picture) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.fromBase64(picture)]))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
      canvas.drawImage(bitmap, 0, 0)
      return canvas.getImageData(0, 0, bitmap.width, bitmap.height).data
    }))
    return one!.filter((green, at) => at % 4 === 1 && Math.abs(green - other![at]!) > 64).length
  }, pictures.map((picture) => picture.toString('base64')))
