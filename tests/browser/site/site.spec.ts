import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect } from '@playwright/test'

import { add, begin, create, exchange, field, fill, fillMemory, names, noDisk, PASSWORD, press, search, startDisk, stopDisk, test, title, unlock } from '../hands'

test.use({ timezoneId: 'Asia/Tokyo' })

const BANK = { Name: 'Bank', Username: '40291177', Password: 'wide-Harbor-41!', Website: 'bank.example' }
const SHOP = { Name: 'Shop', Username: 'ada', Password: 't7kQ2xRm9VbL!', Website: 'shop.example' }

test('the first visit makes a vault', async ({ page, browserName }) => {
  await page.goto('/')
  await press(page, 'Create a vault')
  await expect(field(page, 'Main password')).toBeFocused()
  for (const [password, again, refusal] of [
    ['too short', '', 'At least 12 characters'],
    ['Password1234', 'Password1234', 'Too common'],
    [PASSWORD, `${PASSWORD}s`, 'Not the same'],
  ] as const) {
    await fill(page, 'Main password', password)
    await fill(page, 'Again', again)
    await press(page, 'Create')
    await expect(page.getByRole('alert')).toHaveText(refusal)
  }
  await press(page, 'Suggest')
  await expect(page.getByRole('alert')).toBeEmpty()
  await expect(field(page, 'Main password')).not.toHaveValue(PASSWORD)
  const words = await field(page, 'Main password').inputValue()
  expect(words).toMatch(/^[a-z-]+( [a-z-]+){5}$/)
  await fill(page, 'Again', words)
  await fillMemory(page)
  await press(page, 'Create')
  await expect(page.getByRole('alert')).toHaveText('Not enough memory')
  await press(page, 'Create')
  await expect(title(page)).toHaveText('Sync')
  await expect(page.getByRole('button', { name: 'Sign in to FKN' })).toBeVisible()
  const alone = browserName === 'webkit' ? 'The vault is gone after a week without a visit' : 'Only on this device'
  await expect(page.getByRole('status'), 'before the person says no').toHaveText(alone)
  await press(page, 'Not now')
  await expect(page.getByText('No logins yet')).toBeVisible()
  await expect(page.getByRole('status')).toHaveText(alone)
  await page.reload()
  await unlock(page, words)
  await expect(page.getByText('No logins yet')).toBeVisible()
})

test('Safari keeps the vault of an app in the Dock', async ({ page }) => {
  await page.addInitScript(() => {
    const { matchMedia } = globalThis
    globalThis.matchMedia = (query) => (query === '(display-mode: standalone)' ? { ...matchMedia(query), matches: true } : matchMedia(query))
  })
  await begin(page)
  await expect(page.getByRole('status')).toHaveText('Only on this device')
})

test('the browser is asked once to keep the vault, and not before there is one', async ({ page }) => {
  await page.addInitScript(() => {
    // not on `navigator.storage` itself, which WebKit makes anew
    StorageManager.prototype.persist = async () => {
      document.documentElement.dataset.asked = `${Number(document.documentElement.dataset.asked ?? 0) + 1}`
      return true
    }
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Create a vault' })).toBeVisible()
  await expect(page.locator('html')).not.toHaveAttribute('data-asked')
  await begin(page)
  await add(page, SHOP)
  await expect(page.locator('html')).toHaveAttribute('data-asked', '1')
})

test('a login is added, found, copied and changed', async ({ page }) => {
  await begin(page)
  await press(page, 'New login')
  await expect(field(page, 'Name')).toBeFocused()
  for (const name of ['Name', 'Username', 'Password']) await expect(field(page, name)).toHaveJSProperty('spellcheck', false)
  const first = await field(page, 'Password').inputValue()
  expect(first, 'a new login has a password already').toHaveLength(20)
  await field(page, 'Length').fill('32')
  await field(page, 'Signs').uncheck()
  expect(await field(page, 'Password').inputValue()).toMatch(/^[a-zA-Z0-9]{32}$/)
  for (const typed of ['', 'ab']) {
    await fill(page, 'Password', typed)
    await press(page, 'New')
    await expect(field(page, 'Password'), 'not as short as what stood there').toHaveValue(/^[a-zA-Z0-9]{20}$/)
  }
  await fill(page, 'Name', 'Bäckerei')
  await fill(page, 'Username', 'ada')
  await fill(page, 'Password', 'Rye 0O1l!')
  await fill(page, 'Website', 'no website')
  await press(page, 'Save')
  await expect(page.getByRole('alert')).toHaveText('Not a website')
  // on a phone the keyboard covers whatever is further down
  await expect(page.locator('form > div', { has: page.getByRole('alert') }).getByRole('textbox'), 'the words stand at their field').toBeFocused()
  await fill(page, 'Website', 'bakery.example/?next=https://shop.example')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await press(page, '+ Website')
  await expect(field(page, 'Website').last()).toBeFocused()
  await page.keyboard.type('javascript://bakery.example/%0aalert(1)')
  await press(page, '+ Code')
  await expect(field(page, 'Code')).toBeFocused()
  await page.keyboard.type('GEZDGNBVGY3TQOJQ')
  await press(page, '+ Line')
  await page.keyboard.type('PIN')
  await fill(page, 'Value', '9317')
  await field(page, 'Hidden').check()
  await press(page, 'Save')

  await expect(title(page)).toHaveText('Bäckerei')
  await expect(page.getByRole('link', { name: 'Open' }), 'only what is a website opens').toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Open' })).toHaveAttribute('href', 'https://bakery.example/?next=https://shop.example')
  await expect(page.getByText(/^\d{3} \d{3}$/)).toBeVisible()
  await expect(page.getByText(/^\d+ s$/)).toBeVisible()
  await expect(page.locator('main')).not.toContainText(/Rye|9317/)
  await press(page, 'Show Password')
  await expect(page.locator('.digit, .sign')).toHaveText(['0', '1', '!'])
  await page.evaluate(() => {
    const { writeText } = Clipboard.prototype
    Clipboard.prototype.writeText = () => {
      Clipboard.prototype.writeText = writeText
      return Promise.reject(new DOMException('', 'NotAllowedError'))
    }
  })
  await press(page, 'Copy Password')
  await expect(page.getByRole('button', { name: 'Not copied Password' })).toBeVisible()
  await press(page, 'Copy Password')
  await expect(page.getByRole('button', { name: 'Copied Password', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy Password' })).toBeVisible()
  await press(page, 'Back')
  await search(page).click()
  await page.keyboard.press('ControlOrMeta+V')
  await expect(search(page)).toHaveValue('Rye 0O1l!')
  await expect(page.locator('main'), 'nobody finds a password by searching for it').toHaveText('Nothing found')
  await expect(search(page)).toHaveAccessibleDescription('Nothing found')
  for (const words of ['BACK', 'ada', 'bakery.ex', 'ada back']) {
    await search(page).fill(words)
    await expect(names(page), words).toHaveText(['Bäckerei'])
  }

  await search(page).press('Enter')
  await press(page, 'Edit')
  await fill(page, 'Username', 'ada@mail.example')
  await fill(page, 'Code', '')
  await press(page, 'Save')
  await expect(page.getByText('ada@mail.example')).toBeVisible()
  await expect(page.getByText('Code', { exact: true }), 'what is emptied is gone').toBeHidden()
  await page.getByText('Earlier').click()
  await expect(page.getByText(/^Username, \d+ \w{3}$/)).toBeVisible()
  await expect(page.getByText(/^Code, \d+ \w{3}$/)).toBeVisible()

  await press(page, 'Edit')
  await fill(page, 'Username', 'nobody')
  await press(page, 'Cancel')
  await expect(page.getByText('ada@mail.example')).toBeVisible()
  await press(page, 'Edit')
  await expect(field(page, 'Username'), 'Cancel forgets the edit').toHaveValue('ada@mail.example')
})

test('it locks after the chosen time, and says at once when a password is wrong', async ({ page }) => {
  await page.clock.install()
  await begin(page)
  await add(page, SHOP)
  await press(page, 'Back')
  await press(page, 'Settings')
  await page.getByRole('combobox', { name: 'Lock after' }).selectOption('15 minutes')
  await press(page, 'Back')
  await page.clock.fastForward('14:00')
  await search(page).press('s')
  await page.clock.fastForward('14:00')
  await expect(names(page), 'it was used in between').toHaveText(['Shop'])
  await page.clock.fastForward('02:00')
  await expect(field(page, 'Main password')).toBeFocused()
  await expect(page.locator('body')).not.toContainText('Shop')
  await unlock(page, 'not this one')
  await expect(page.getByRole('alert')).toHaveText(/^Wrong password\. It was set on \d+ \w{3}$/)
  await expect(field(page, 'Main password')).toBeFocused()
  await unlock(page)
  await expect(names(page)).toHaveText(['Shop'])
})

test('after a sleep it locks as soon as somebody is there', async ({ page }) => {
  // no timer has run yet by then
  await page.addInitScript(() => Object.assign(globalThis, { setInterval: () => 0 }))
  await begin(page)
  await press(page, 'Settings')
  await page.getByRole('combobox', { name: 'Lock after' }).selectOption('15 minutes')
  const shows = () => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  for (const [hours, wake] of [[5, () => page.mouse.move(100, 100)], [10, shows]] as const) {
    await page.clock.setSystemTime(Date.now() + hours * 3_600_000)
    await expect(title(page)).toHaveText('Settings')
    await wake()
    await unlock(page)
  }
})

test('a deleted login comes back, and an erased one does not', async ({ page }) => {
  await begin(page)
  await add(page, SHOP)
  await press(page, 'Delete')
  await expect(page.getByText('No logins yet')).toBeVisible()
  await press(page, 'Settings')
  await press(page, 'Deleted 1')
  await press(page, 'Restore Shop')
  await expect(page.getByText('Nothing deleted')).toBeVisible()
  await press(page, 'Back')
  await press(page, 'Back')
  await page.getByRole('button', { name: 'Shop ada' }).click()
  await press(page, 'Delete')
  await press(page, 'Settings')
  await press(page, 'Deleted 1')
  await press(page, 'Erase Shop')
  await expect(page.getByRole('dialog')).toContainText('This cannot be undone.')
  await press(page, 'Cancel')
  await expect(names(page)).toHaveText(['Shop'])
  await press(page, 'Erase Shop')
  await page.getByRole('dialog').getByRole('button', { name: 'Erase' }).click()
  await expect(page.getByText('Nothing deleted')).toBeVisible()
})

test('two tabs show the same, and an edit in each of them stays', async ({ page, context }) => {
  await begin(page)
  await add(page, SHOP)
  const other = await context.newPage()
  await other.goto('/')
  await unlock(other)
  await other.getByRole('button', { name: 'Shop ada' }).click()
  await press(page, 'Edit')
  await press(other, 'Edit')
  await fill(page, 'Username', 'ada@work.example')
  await fill(other, 'Password', 'changed in the other tab')
  await press(page, 'Save')
  await press(other, 'Save')
  await expect(other.getByText('ada@work.example')).toBeVisible()
  await press(page, 'Show Password')
  await expect(page.getByText('changed in the other tab')).toBeVisible()
  await press(other, 'Delete')
  await expect(page.getByText('No logins yet'), 'a login that is gone is not shown').toBeVisible()
})

test('Lock now locks every tab at once', async ({ page, context }) => {
  await begin(page)
  await add(page, SHOP)
  const other = await context.newPage()
  await other.goto('/')
  await unlock(other)
  await expect(names(other)).toHaveText(['Shop'])
  await press(page, 'Back')
  await press(page, 'Settings')
  await press(page, 'Lock now')
  await expect(field(page, 'Main password')).toBeVisible()
  await expect(field(other, 'Main password')).toBeVisible()
  await expect(other.locator('body')).not.toContainText('Shop')
})

test("the browser's own way back works", async ({ page }) => {
  await begin(page)
  await add(page, BANK)
  await press(page, 'Back')
  await add(page, SHOP)
  await press(page, 'Back')
  await search(page).fill('shop')
  await search(page).press('Enter')
  await press(page, 'Edit')
  await expect(title(page)).toHaveText('Edit')
  await page.goBack()
  await expect(title(page)).toHaveText('Shop')
  await page.goBack()
  await expect(search(page)).toHaveValue('shop')
  await expect(names(page)).toHaveText(['Shop'])
  await page.goForward()
  await expect(title(page)).toHaveText('Shop')
  await page.reload()
  await unlock(page)
  await expect(names(page), 'the address does not say which login it was').toHaveText(['Bank', 'Shop'])
  await press(page, 'New login')
  await page.keyboard.type('Cinema')
  await page.goBack()
  await press(page, 'New login')
  await expect(field(page, 'Name'), 'what somebody typed is not lost on the way back').toHaveValue('Cinema')
  await press(page, 'Cancel')
  await press(page, 'New login')
  await expect(field(page, 'Name')).toHaveValue('')
  await press(page, 'Cancel')
  await page.goto('/#login/nobody')
  await expect(names(page), 'a login that is not there').toHaveText(['Bank', 'Shop'])
})

test('the browser asks before what somebody typed is lost, and for nothing else', async ({ page }) => {
  const asks = () => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })))
  await begin(page)
  await press(page, 'New login')
  expect(await asks(), 'its password may be in use already').toBe(true)
  await page.goBack()
  await expect(search(page)).toBeVisible()
  expect(await asks(), 'nobody typed anything').toBe(false)
  await press(page, 'New login')
  await page.keyboard.type('Cinema')
  await page.goBack()
  await expect(search(page)).toBeVisible()
  expect(await asks()).toBe(true)
  await press(page, 'New login')
  await press(page, 'Cancel')
  await expect(search(page)).toBeVisible()
  expect(await asks()).toBe(false)

  await press(page, 'New login')
  await page.keyboard.type('Cinema')
  await page.goBack()
  await press(page, 'Settings')
  await press(page, 'Remove from this device')
  await press(page, 'Remove')
  await create(page)
  expect(await asks(), 'it was an edit of the vault that is gone').toBe(false)
  await press(page, 'New login')
  await expect(field(page, 'Name')).toHaveValue('')
})

test('the keyboard alone is enough', async ({ page, browserName }) => {
  // Safari on a Mac leaves buttons out of Tab, unless Option is held
  const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
  const go = async (name: string) => {
    const here = () => page.evaluate(() => document.activeElement?.textContent || document.activeElement?.ariaLabel)
    for (let presses = 0; presses < 30 && (await here()) !== name; presses += 1) await page.keyboard.press(tab)
    await page.keyboard.press('Enter')
  }
  await page.goto('/')
  await expect(title(page)).toBeFocused()
  await go('Create a vault')
  await expect(field(page, 'Main password')).toBeFocused()
  await page.keyboard.type(PASSWORD)
  await page.keyboard.press(tab)
  await page.keyboard.type(PASSWORD)
  await page.keyboard.press('Enter')
  await expect(title(page)).toHaveText('Sync')
  await go('Not now')
  for (const name of ['Bank', 'Cinema', 'Shop']) {
    await expect(search(page)).toBeFocused()
    await go('New login')
    await expect(field(page, 'Name')).toBeFocused()
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
    await expect(title(page)).toHaveText(name)
    await page.keyboard.press('Shift+' + tab)
    await go('Back')
  }
  const row = (name: string) => page.locator('.row', { hasText: name })
  await expect(search(page)).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(row('Bank')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(row('Shop')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(row('Cinema')).toBeFocused()
  await page.keyboard.type('sh')
  await expect(search(page)).toHaveValue('sh')
  await page.keyboard.press('ArrowDown')
  await expect(search(page), 'the only row is the one that Enter takes').toBeFocused()
  await page.keyboard.press('Enter')
  await expect(title(page)).toHaveText('Shop')
})

test('what goes in comes out: import, export and a backup', async ({ page, browser }) => {
  // the 23rd in Tokyo
  await page.clock.setFixedTime('2026-12-22T20:00:00Z')
  await begin(page)
  const login = { username: '40291177', password: 'wide-Harbor-41!', uris: [{ uri: 'https://bank.example' }] }
  const bitwarden = { encrypted: false, folders: [{ id: 'f1', name: 'Money' }], items: [
    { id: 'b4e3', type: 1, name: 'Bank', folderId: 'f1', login },
    // another program may have any text there
    { id: 'c5/f2 "ü"', type: 2, name: 'Wi-Fi', notes: 'attic', secureNote: { type: 0 } },
  ] }
  const choose = (name: string, buffer: Buffer) => page.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/plain', buffer })
  const saved = async (button: () => Promise<void>) => {
    const [download] = await Promise.all([page.waitForEvent('download'), button()])
    return { name: download.suggestedFilename(), content: await readFile(await download.path()) }
  }
  await press(page, 'Import')
  await page.evaluate(() => {
    // as for a file that was moved or changed since
    const { bytes } = Blob.prototype
    Blob.prototype.bytes = () => {
      Blob.prototype.bytes = bytes
      return Promise.reject(new DOMException('', 'NotReadableError'))
    }
  })
  await choose('gone.csv', Buffer.from('url,username,password'))
  await expect(page.getByRole('alert')).toHaveText('Not a file that Vault can read')
  await choose('locked.json', Buffer.from(JSON.stringify({ encrypted: true, encKeyValidation_DO_NOT_EDIT: '2.x', items: [] })))
  await expect(page.getByRole('alert')).toHaveText('This file only opens in Bitwarden. Export it again with a password.')
  await choose('notes.txt', Buffer.from('nothing that anybody exports'))
  await expect(page.getByRole('alert')).toHaveText('Not a file that Vault can read')
  await choose('bitwarden.json', Buffer.from(JSON.stringify(bitwarden)))
  await expect(page.getByText('1 login, 1 note')).toBeVisible()
  await press(page, 'Import')
  await expect(page.getByText('Now delete the file')).toBeVisible()
  await press(page, 'Done')
  await expect(names(page)).toHaveText(['Bank', 'Wi-Fi'])
  await search(page).fill('money')
  await expect(names(page), 'a folder is found, too').toHaveText(['Bank'])

  await press(page, 'Settings')
  await press(page, 'Export')
  await expect(page.getByRole('dialog')).toContainText('This file is not locked.')
  const plain = await saved(() => page.getByRole('dialog').getByRole('button', { name: 'Export' }).click())
  expect(plain.name, 'the day where the person is').toBe('vault-2026-12-23.json')
  expect(JSON.parse(plain.content.toString()).items.map(({ name }: { name: string }) => name)).toEqual(['Bank', 'Wi-Fi'])
  const backup = await saved(() => press(page, 'Save a backup'))
  expect(backup.name).toBe('vault-2026-12-23.vault')
  expect(backup.content.toString()).not.toContain('Bank')

  const elsewhere = await browser.newContext()
  const fresh = await elsewhere.newPage()
  await fresh.goto('/')
  await press(fresh, 'Open my vault')
  const file = { name: backup.name, mimeType: 'application/octet-stream', buffer: backup.content }
  await fresh.locator('input[type=file]').setInputFiles({ ...file, buffer: Buffer.from('no backup') })
  await expect(fresh.getByRole('alert')).toHaveText('Not a file that Vault can read')
  await fresh.locator('input[type=file]').setInputFiles(file)
  await fill(fresh, 'Main password', 'not this one')
  await press(fresh, 'Open')
  await expect(fresh.getByRole('alert'), 'a backup can have the main password before').toHaveText(/^Wrong password\. It was set on 23 Dec$/)
  await fill(fresh, 'Main password', PASSWORD)
  await press(fresh, 'Open')
  await expect(names(fresh)).toHaveText(['Bank', 'Wi-Fi'])

  // a backup brings back what was erased, and one of another vault asks for its password
  await fresh.getByRole('button', { name: 'Wi-Fi' }).click()
  await press(fresh, 'Delete')
  await press(fresh, 'Settings')
  await press(fresh, 'Import')
  await fresh.locator('input[type=file]').setInputFiles(file)
  await press(fresh, 'Import')
  await press(fresh, 'Done')
  await press(fresh, 'Import')
  await fresh.locator('input[type=file]').setInputFiles('docs/example.vault')
  await press(fresh, 'Import')
  await fill(fresh, 'Its password', JSON.parse(await readFile('docs/example.json', 'utf8')).password)
  await press(fresh, 'Import')
  await press(fresh, 'Done')
  await press(fresh, 'Back')
  await expect(names(fresh)).toHaveText(['Bank', 'Bank', 'Card', 'Library', 'Wi-Fi', 'Wi-Fi'])
  await elsewhere.close()
})

test("FKN's frame may come into the page, and is seen only with a class", async ({ page }) => {
  await page.route('https://fkn.app/**', (route) => route.fulfill({ contentType: 'text/html', body: '' }))
  await page.goto('/')
  const loaded = page.waitForEvent('requestfinished', (request) => request.url() === 'https://fkn.app/')
  await page.evaluate(() => void document.body.append(Object.assign(document.createElement('iframe'), { src: 'https://fkn.app/', title: 'FKN' })))
  await loaded
  await expect(page.locator('iframe')).toBeHidden()
  await page.evaluate(() => document.documentElement.classList.add('fkn'))
  await expect(page.locator('iframe')).toBeVisible()
})

test('a new main password opens the vault from then on', async ({ page }) => {
  await begin(page)
  await press(page, 'Settings')
  await press(page, 'Main password')
  await fill(page, 'Main password', 'a new one for the winter')
  await fill(page, 'Again', 'a new one for the winter')
  await press(page, 'Save')
  await expect(title(page)).toHaveText('Settings')
  await page.reload()
  await unlock(page)
  await expect(page.getByRole('alert')).toContainText('Wrong password')
  await unlock(page, 'a new one for the winter')
  await expect(title(page)).toHaveText('Settings')
})

test('a copy that the disk changed is not used, and removing it leaves the two ways to go on', async ({ page }) => {
  await begin(page)
  await exchange(page, 'damaged')
  await expect(page.getByText("This device's copy is damaged")).toBeVisible()
  await press(page, 'Remove from this device')
  await expect(page.getByRole('dialog')).toContainText('This cannot be undone.')
  await press(page, 'Remove')
  await expect(page.getByRole('button', { name: 'Sign in to FKN' })).toBeVisible()
  await expect(field(page, 'Open a backup')).toBeAttached()
})

test('a disk that does not answer for a moment is no damage', async ({ page, context }) => {
  await begin(page)
  await add(page, SHOP)
  await press(page, 'Back')
  const other = await context.newPage()
  await other.goto('/')
  await unlock(other)
  await stopDisk(page)
  await add(other, BANK)
  await expect(page.locator('body')).toHaveAttribute('data-asked')
  await expect(names(page), 'what it knows stays').toHaveText(['Shop'])
  await startDisk(page)
  await expect(names(page), 'it looks again by itself').toHaveText(['Bank', 'Shop'])

  await page.reload()
  await expect(field(page, 'Main password')).toBeVisible()
  await stopDisk(page)
  await unlock(page)
  await expect(page.getByRole('alert')).toHaveText('Try again')
  await startDisk(page)
  await fillMemory(page)
  await unlock(page)
  await expect(page.getByRole('alert')).toHaveText('Not enough memory')
  await unlock(page)
  await expect(names(page)).toHaveText(['Bank', 'Shop'])
})

test('a browser without storage says so, and goes on once there is some', async ({ page }) => {
  await page.addInitScript(noDisk)
  await page.goto('/')
  await expect(page.locator('.app')).toHaveText("VaultVault cannot use this browser's storage")
  await startDisk(page)
  await expect(page.getByRole('button', { name: 'Create a vault' })).toBeVisible()
})

test('an older version leaves the file of a newer one alone', async ({ page }) => {
  await begin(page)
  await exchange(page, 'newer')
  await expect(page.locator('.app'), 'there is no button to remove it').toHaveText('VaultUpdate Vault to open it')
  await page.reload()
  await unlock(page)
  await expect(page.getByRole('alert')).toHaveText('Update Vault to open it')
})

test('removing the vault says first what is lost', async ({ page }) => {
  await begin(page)
  await page.reload()
  await press(page, 'Remove from this device')
  await expect(page.getByRole('dialog')).toContainText('The vault is only on this device. It will be gone.')
  await page.keyboard.press('Escape')
  await expect(field(page, 'Main password')).toBeVisible()
  await press(page, 'Remove from this device')
  await press(page, 'Remove')
  await expect(page.getByRole('button', { name: 'Create a vault' })).toBeVisible()
})

test('a browser writes nothing of an open vault to its disk but the locked file', async ({ playwright, browserName, baseURL }, info) => {
  test.skip(browserName === 'webkit', 'this one has neither a history nor a session to go on with')
  const profile = info.outputPath('profile')
  const context = await playwright[browserName].launchPersistentContext(profile, {
    baseURL,
    // Playwright switches off that Firefox goes on with the last session
    ...(browserName === 'firefox' ?
      { firefoxUserPrefs: { 'media.volume_scale': '0.0', 'browser.startup.page': 3 } } :
      { channel: 'chromium', args: ['--mute-audio'] }),
  })
  const page = await context.newPage()
  await begin(page)
  await press(page, 'Import')
  const buffer = Buffer.from('url,username,password\nhttps://clinic.example,ada@mail.example,wide-Harbor-41!')
  await page.locator('input[type=file]').setInputFiles({ name: 'logins.csv', mimeType: 'text/csv', buffer })
  await press(page, 'Import')
  await press(page, 'Done')
  await page.getByRole('button', { name: 'clinic.example ada@mail.example' }).click()
  await press(page, 'Edit')
  const typed = { Username: 'fern_and_moss', Password: 'uV6kTe9sWb3y', Note: 'Hotline 0800 555 0100' }
  await press(page, '+ Note')
  for (const [label, value] of Object.entries(typed)) await fill(page, label, value)
  await press(page, 'Save')
  await press(page, 'Edit')
  await expect(field(page, 'Password')).toHaveValue(typed.Password)
  await context.close()

  const files = (await readdir(profile, { recursive: true, withFileTypes: true })).filter((one) => one.isFile())
  const written = await Promise.all(files.map((one) => readFile(join(one.parentPath, one.name))))
  const has = (text: string) => written.some((file) => file.includes(text) || file.includes(text, 0, 'utf16le'))
  expect(has(`${baseURL}/#edit`), 'the address is there').toBe(true)
  // whoever has it can try sites and usernames against it
  const id = createHash('sha256').update('["https://clinic.example","ada@mail.example"]').digest('hex').slice(0, 16)
  expect([id, 'clinic.example', 'ada@mail.example', 'wide-Harbor-41!', ...Object.values(typed)].filter(has)).toEqual([])
})
