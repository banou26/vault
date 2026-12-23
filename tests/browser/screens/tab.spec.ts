import { expect, type Page } from '@playwright/test'

import { changed, field, fill, names, PASSWORD, press, search, stand, test, title, unlock } from '../hands'
import { LOGINS } from '../logins'

test.use({ baseURL: 'http://localhost:4570' })

const OTHER = 'another main password'
const WRONG = /^Wrong password\. It was set on \d+ \w{3}$/
const line = (page: Page) => page.getByRole('status')
const writes = (page: Page) => page.evaluate(() => standIn.mine.writes)
/** The person comes back to this window, when no sync runs that began before. */
const comeBack = (page: Page) =>
  page.evaluate(async () => {
    await standIn.vault.sync()
    document.dispatchEvent(new Event('visibilitychange'))
  })
const fknIs = (page: Page, why?: typeof standIn.why) => page.evaluate((why) => void (standIn.why = why), why)

/** FKN says nothing until `answer`. */
const hold = (page: Page) =>
  page.evaluate(() => void (standIn.wait = new Promise((done) => addEventListener('answer', () => done(), { once: true }))))
const answer = (page: Page) => page.evaluate(() => void dispatchEvent(new Event('answer')))

/** The vault of `stand`, once it is at FKN. */
const share = async (page: Page) => {
  await stand(page, '/?tab')
  await press(page, 'Sync')
  await press(page, 'Sign in to FKN')
  await press(page, 'Sync with Ben')
  await expect(line(page)).toHaveText('Synced')
  await press(page, 'Done')
}
/** Another vault is in the account, with these logins in it. */
const putOther = (page: Page, ...names: string[]) =>
  page.evaluate(async ({ password, names }) => {
    const other = standIn.computer()
    await other.create(password)
    for (const name of names) await other.set(name, { name, password: 'made up' })
    standIn.mine.put((await other.backup())!)
  }, { password: OTHER, names })

test('setup goes step by step', async ({ page }) => {
  await page.goto('/?tab#create')
  await expect(field(page, 'Main password'), 'not before the yes').toHaveCount(0)
  await press(page, 'Agree')
  await fill(page, 'Main password', PASSWORD)
  await fill(page, 'Again', PASSWORD)
  await press(page, 'Create')
  await expect(page.locator('main li')).toHaveText(["Turn off Chrome's password saving", 'Pin Vault', 'Import', 'Sync'])
  await press(page, "Turn off Chrome's password saving")
  await expect(page.locator('main li')).toHaveText(['Pin Vault', 'Import', 'Sync'])
  await press(page, 'Import')
  await press(page, 'Back')
  await press(page, 'Done')
  await expect(page.getByText('No logins yet')).toBeVisible()
})

test('an empty account gets nothing before the person said whose it is', async ({ page }) => {
  await stand(page, '/?tab')
  await expect(line(page)).toHaveText('Only on this device')
  await press(page, 'Sync')
  await press(page, 'Sign in to FKN')
  await expect(page.getByRole('button', { name: 'Sync with Ben' })).toBeVisible()
  await expect(line(page)).toHaveText('No vault in this account')
  expect(await writes(page)).toBe(0)
  await press(page, 'Sync with Ben')
  await expect(line(page)).toHaveText('Synced')
  await expect(page.getByRole('link', { name: 'Save a recovery code for FKN' })).toHaveAttribute('href', /^https:\/\/fkn\.app\//)
  await press(page, 'Done')
  await page.getByRole('button', { name: 'Shop ada', exact: true }).click()
  await press(page, 'Delete')
  await expect(line(page)).toHaveText('Synced')
  expect(await writes(page), 'from then on a change goes out by itself').toBe(2)
})

test('it says why FKN was not asked, and what to do', async ({ page }) => {
  await share(page)
  for (const [why, text, button] of [
    ['signed out', 'Signed out of FKN', 'Sign in'],
    ['shut', 'FKN is locked', 'Unlock'],
    ['silent', 'Not synced yet', 'Try again'],
  ] as const) {
    await fknIs(page, why)
    await comeBack(page)
    await expect(line(page)).toHaveText(text)
    await page.evaluate((id) => standIn.vault.remove(id), Object.keys(LOGINS)[(await writes(page)) - 1]!)
    if (why === 'silent') await fknIs(page)
    await press(page, button)
    await expect(line(page)).toHaveText('Synced')
  }
  expect(await writes(page), 'each change that waited').toBe(4)

  // what came from FKN does not fit on the disk
  await page.evaluate(() => {
    const { sync } = standIn.vault
    standIn.vault.sync = async () => {
      standIn.vault.sync = sync
      throw new Error('no room')
    }
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(line(page)).toHaveText('Not saved')
  await press(page, 'Try again')
  await expect(line(page)).toHaveText('Synced')
})

test('a sign-in begins once, and says when FKN was not reached', async ({ page }) => {
  const calls = () => page.evaluate(() => standIn.calls)
  await stand(page, '/?tab')
  await press(page, 'Sync')
  await page.evaluate(() => void (standIn.whyThen = 'silent'))
  await hold(page)
  const button = page.getByRole('button', { name: 'Sign in to FKN' })
  await button.click()
  await expect(button).toBeDisabled()
  await button.click({ force: true })
  expect(await calls(), 'in the extension each one opens a tab').toEqual([['signIn']])
  await answer(page)
  await expect(line(page)).toHaveText('FKN was not reached')
  await page.evaluate(() => void (standIn.whyThen = undefined))
  await button.click()
  await expect(line(page)).toHaveText('No vault in this account')

  await press(page, 'Sync with Ben')
  await press(page, 'Done')
  await fknIs(page, 'signed out')
  await comeBack(page)
  await expect(line(page)).toHaveText('Signed out of FKN')
  await hold(page)
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  await press(page, 'Sign in')
  expect(await calls(), 'also while a sync runs by itself, which can take long').toHaveLength(3)
})

test('another vault is looked at before both are put together', async ({ page }) => {
  await stand(page, '/?tab')
  await putOther(page, 'Bakery')
  await press(page, 'Sync')
  await press(page, 'Sign in to FKN')
  await expect(line(page)).toHaveText('Another vault in this account')
  await press(page, 'Open it')
  await fill(page, 'Its main password', PASSWORD)
  await press(page, 'Open')
  await expect(page.getByRole('alert')).toHaveText(WRONG)
  await fill(page, 'Its main password', OTHER)
  await press(page, 'Open')
  await expect(page.locator('main')).toContainText('1 loginBakery')
  await putOther(page, 'Swimming pool', 'Tax office')
  await press(page, 'Put both together')
  await expect(page.getByRole('alert')).toHaveText('It was just changed')
  await expect(page.locator('main')).toContainText('2 loginsSwimming poolTax officeThen its main password opens both.')
  expect(await writes(page), 'nothing of ours is there before the person said so').toBe(0)
  await press(page, 'Put both together')
  await expect(line(page)).toHaveText('Synced')
  await search(page).fill('t')
  await expect(names(page).filter({ hasText: /Tax|Trains/ })).toHaveText(['Tax office', 'Trains'])
  await page.reload()
  await expect(search(page)).toBeVisible()
  await page.evaluate(() => {
    standIn.vault.lock()
    standIn.tell()
  })
  await unlock(page, OTHER)
  await expect(search(page), 'it is the other vault now, with its main password').toBeVisible()
})

test('another vault is replaced only after a second yes', async ({ page }) => {
  await stand(page, '/?tab')
  await putOther(page, 'Bakery')
  await press(page, 'Sync')
  await press(page, 'Sign in to FKN')
  await press(page, 'Open it')
  await press(page, 'Replace it')
  await expect(page.getByRole('dialog')).toContainText('The other vault will be gone.')
  expect(await writes(page)).toBe(0)
  await page.getByRole('dialog').getByRole('button', { name: 'Replace it' }).click()
  await expect(line(page)).toHaveText('Synced')
  const there = await page.evaluate(async (password) => (await standIn.computer().other(standIn.mine.fkn, password)).logins.length, PASSWORD)
  expect(there).toBe(Object.keys(LOGINS).length)
})

test('a copy at FKN that does not open is replaced only by the person', async ({ page }) => {
  await share(page)
  await page.evaluate(() => {
    standIn.mine.put(new Uint8Array(5000))
  })
  await comeBack(page)
  await expect(line(page)).toHaveText('The copy at FKN does not open')
  expect(await writes(page)).toBe(1)
  await press(page, 'Replace it')
  await expect(line(page)).toHaveText('Synced')
  await page.evaluate(() => {
    standIn.mine.put(new TextEncoder().encode('{"format":2}\n'))
  })
  await comeBack(page)
  await expect(line(page)).toHaveText('Update Vault to sync')
  await expect(page.locator('footer').getByRole('button'), 'an older app never writes over a newer file').toHaveCount(0)
  expect(await writes(page)).toBe(2)
})

/** Another device has a new main password for the vault, and this one is locked. */
const changeElsewhere = (page: Page) =>
  page.evaluate(async ({ password, next }) => {
    const other = standIn.computer()
    await other.unlockFrom(standIn.mine.fkn, password)
    await other.changePassword(next)
    await other.sync(standIn.mine.fkn)
    standIn.vault.lock()
    standIn.tell()
  }, { password: PASSWORD, next: OTHER })

test('a main password from another device opens this one by itself', async ({ page }) => {
  await share(page)
  await changeElsewhere(page)
  await unlock(page, 'not this one')
  await expect(page.getByRole('alert')).toHaveText(WRONG)
  await page.evaluate(() => {
    const { read } = standIn.mine.fkn
    standIn.mine.fkn.read = async () => {
      standIn.mine.fkn.read = read
      standIn.calls.push(['read'])
      throw new Error('an answer that nobody thought of')
    }
  })
  await unlock(page, OTHER)
  await expect.poll(() => page.evaluate(() => standIn.calls.at(-1))).toEqual(['read'])
  await expect(page.getByRole('alert')).toHaveText('Wrong password')
  await fknIs(page, 'silent')
  await unlock(page, OTHER)
  await expect(page.getByRole('alert')).toHaveText('Wrong password. FKN was not reached')
  await fknIs(page)
  await unlock(page, OTHER)
  await expect(line(page)).toHaveText('Synced')
})

test('a device that is signed out of FKN gets to a new main password by signing in', async ({ page }) => {
  const signIn = page.getByRole('button', { name: 'Sign in to FKN' })
  await share(page)
  await changeElsewhere(page)
  await expect(signIn, 'nobody needs it yet').toHaveCount(0)
  for (const [why, words] of [['shut', 'FKN is locked'], ['signed out', 'Signed out of FKN']] as const) {
    await fknIs(page, why)
    await unlock(page, OTHER)
    await expect(page.getByRole('alert')).toHaveText(`Wrong password. ${words}`)
    await expect(signIn).toBeVisible()
  }
  await page.evaluate(() => void (standIn.whyThen = 'silent'))
  await signIn.click()
  await expect(page.getByRole('alert')).toHaveText('FKN was not reached')
  await page.evaluate(() => void (standIn.whyThen = 'signed out'))
  await signIn.click()
  await expect(page.getByRole('alert'), 'the person closed it').toBeEmpty()

  await page.evaluate(() => void (standIn.whyThen = undefined))
  await fill(page, 'Main password', 'not this one')
  await signIn.click()
  await expect(page.getByRole('alert')).toHaveText(WRONG)
  await expect(signIn).toHaveCount(0)
  await fknIs(page, 'signed out')
  await unlock(page, OTHER)
  await signIn.click()
  await expect(line(page)).toHaveText('Synced')
})

test('after unlocking it brings in what changed elsewhere, also at a login', async ({ page }) => {
  await share(page)
  await page.getByRole('button', { name: 'Shop ada', exact: true }).click()
  await page.evaluate(async (password) => {
    const other = standIn.computer()
    await other.unlockFrom(standIn.mine.fkn, password)
    await other.set('shop', { username: 'ada@work.example' })
    await other.sync(standIn.mine.fkn)
    standIn.vault.lock()
    standIn.tell()
  }, PASSWORD)
  await unlock(page)
  await expect(title(page)).toHaveText('Shop')
  await expect(page.locator('main')).toContainText('Usernameada@work.example')
})

test('a lock in the middle of a look at the vault is no damage', async ({ page }) => {
  await stand(page, '/?tab')
  await page.evaluate(() => {
    const { list } = standIn.vault
    standIn.vault.list = () => {
      standIn.vault.list = list
      standIn.vault.lock()
      return list()
    }
    standIn.tell()
  })
  await unlock(page)
  await expect(search(page)).toBeVisible()
})

test('a slow look at the vault never hides a newer one', async ({ page }) => {
  await stand(page, '/?tab')
  await page.evaluate(async () => {
    const { list, set } = standIn.vault
    const answer = Promise.withResolvers<void>()
    standIn.vault.list = async () => {
      standIn.vault.list = list
      const before = await list()
      await answer.promise
      return before
    }
    standIn.tell()
    await new Promise((done) => setTimeout(done, 100))
    await set('shop', { name: 'Another shop' })
    standIn.tell()
    addEventListener('answer', () => answer.resolve(), { once: true })
  })
  await expect(names(page).first()).toHaveText('Another shop')
  await page.evaluate(async () => {
    dispatchEvent(new Event('answer'))
    await new Promise((done) => setTimeout(done, 100))
  })
  await expect(names(page).first()).toHaveText('Another shop')
})

test('a new login shows at once after it was saved', async ({ page }) => {
  await stand(page, '/?tab')
  await press(page, 'New login')
  await page.keyboard.type('Bakery')
  await page.evaluate(() => {
    // whoever saves looks at the vault, and so does every window once the disk was written. The second look takes longer
    const { list } = standIn.vault
    standIn.vault.list = async () => {
      standIn.vault.list = () => new Promise((done) => setTimeout(() => done(list()), 300))
      standIn.tell()
      return list()
    }
    const titles = new Set<string>()
    const look = () => {
      titles.add(document.querySelector('h1')!.textContent!)
      document.body.dataset.titles = [...titles].join()
      requestAnimationFrame(look)
    }
    look()
  })
  await press(page, 'Save')
  await expect(title(page)).toHaveText('Bakery')
  await expect(page.locator('body'), 'not the list in between').toHaveAttribute('data-titles', 'New login,Bakery')
})

test('an edit that was left goes on, whatever else is edited meanwhile', async ({ page }) => {
  const bank = page.getByRole('button', { name: 'Bank 40291177', exact: true })
  await stand(page, '/?tab')
  await press(page, 'New login')
  await page.keyboard.type('Swimming pool')
  const password = await field(page, 'Password').inputValue()
  await page.goBack()
  for (const way of ['Cancel', 'Save']) {
    await bank.click()
    await press(page, 'Edit')
    await fill(page, 'Password', 'half of a new one')
    await page.goBack()
    await press(page, 'Edit')
    await expect(field(page, 'Password')).toHaveValue('half of a new one')
    await press(page, way)
    await press(page, 'Back')
    await press(page, 'New login')
    await expect(field(page, 'Name'), `after ${way}`).toHaveValue('Swimming pool')
    await expect(field(page, 'Password'), 'a website may have it already').toHaveValue(password)
    await page.goBack()
  }
  await bank.click()
  await press(page, 'Edit')
  await expect(field(page, 'Password')).toHaveValue('half of a new one')

  // the popup leaves another one while this tab is open
  await page.evaluate(() => {
    const login = { name: 'Bakery', sites: [], lines: [] }
    sessionStorage.setItem('draft', JSON.stringify([...JSON.parse(sessionStorage.getItem('draft')!), { id: 'bakery', before: login, after: login }]))
  })
  await fill(page, 'Username', 'ada')
  const names = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('draft')!).map(({ after }: { after: { name: string } }) => after.name))
  await expect.poll(names).toEqual(['Swimming pool', 'Bakery', 'Bank'])
})

test('an edit goes on when its login is deleted meanwhile, and saving brings it back', async ({ page }) => {
  await stand(page, '/?tab')
  await page.getByRole('button', { name: 'Shop ada', exact: true }).click()
  await press(page, 'Edit')
  await fill(page, 'Password', 'q8Xw-new-3Lm!')
  await page.evaluate(async () => {
    await standIn.vault.remove('shop')
    standIn.tell()
    await new Promise((done) => setTimeout(done, 200))
  })
  await press(page, 'Save')
  await expect(title(page)).toHaveText('Shop')
  await press(page, 'Show Password')
  await expect(page.locator('main')).toContainText('q8Xw-new-3Lm!')
})

test('a late answer of FKN leaves alone what somebody types meanwhile', async ({ page }) => {
  await share(page)
  await page.evaluate(() => {
    standIn.vault.lock()
    standIn.tell()
  })
  await hold(page)
  await unlock(page, 'not this one')
  await expect(page.getByRole('alert')).toHaveText('Wrong password')
  await expect(field(page, 'Main password')).toBeFocused()
  await page.keyboard.type('seven')
  await expect(field(page, 'Main password'), 'what was wrong is typed over').toHaveValue('seven')
  await answer(page)
  await expect(page.getByRole('alert')).toHaveText(/It was set on/)
  await page.keyboard.type(' small')
  await expect(field(page, 'Main password')).toHaveValue('seven small')
})

test('a new device opens the vault of the account', async ({ page }) => {
  await page.goto('/?tab')
  await press(page, 'Agree')
  await press(page, 'Open my vault')
  await page.evaluate(() => void (standIn.whyThen = 'signed out'))
  await press(page, 'Sign in to FKN')
  await expect(title(page), 'the person closed it').toHaveText('Open my vault')
  await page.evaluate(() => void (standIn.whyThen = undefined))
  await press(page, 'Sign in to FKN')
  await expect(page.getByRole('alert')).toHaveText('No vault in this account')
  await putOther(page, 'Bakery')
  await press(page, 'Sign in to FKN')
  await fill(page, 'Main password', PASSWORD)
  await press(page, 'Open')
  await expect(page.getByRole('alert')).toHaveText(WRONG)
  await fill(page, 'Main password', OTHER)
  await press(page, 'Open')
  await expect(page.locator('main li')).toHaveText(["Turn off Chrome's password saving", 'Pin Vault', 'Import'])
  await press(page, 'Done')
  await expect(names(page)).toHaveText(['Bakery'])
  await expect(line(page)).toHaveText('Synced')
  expect(await writes(page)).toBe(0)
})

test('a locked device says that its last changes are lost, when it cannot send them', async ({ page }) => {
  await share(page)
  await fknIs(page, 'silent')
  await page.evaluate(() => standIn.vault.set('shop', { username: 'ada@work.example' }))
  await changeElsewhere(page)
  await fknIs(page)
  await press(page, 'Remove from this device')
  await expect(page.getByRole('dialog')).toContainText('The last changes are only on this device. They will be gone.')
})

test('it sends what waits before it says what is lost', async ({ page }) => {
  await share(page)
  await page.evaluate(async () => {
    standIn.why = 'silent'
    await standIn.vault.set('shop', { username: 'ada@work.example' })
    standIn.tell()
  })
  await press(page, 'Settings')
  for (const [why, words] of [['silent', 'FKN was not reached'], ['shut', 'FKN is locked'], ['signed out', 'Signed out of FKN']] as const) {
    await fknIs(page, why)
    await press(page, 'Remove from this device')
    await expect(page.getByRole('dialog'), 'nobody knows what is there').toContainText(`${words}. This may be the only copy.`)
    await press(page, 'Cancel')
  }
  await fknIs(page)
  await hold(page)
  await press(page, 'Remove from this device')
  await expect(page.getByRole('dialog')).toContainText('Not synced yet')
  await page.getByRole('button', { name: 'Remove', exact: true }).click({ force: true })
  await answer(page)
  await expect(page.getByRole('dialog'), 'nothing was removed before').toContainText('The vault stays at FKN.')
  expect(await writes(page)).toBe(2)
  await page.evaluate(() => {
    const { forget } = standIn.vault
    standIn.vault.forget = async () => {
      standIn.vault.forget = forget
      throw new Error('no disk')
    }
  })
  await press(page, 'Remove')
  await expect(page.getByRole('dialog')).toContainText('Not saved')
  await press(page, 'Remove')
  await expect(page.getByRole('button', { name: 'Agree' }), 'as it was after installing').toBeVisible()
})

test('a coloured letter stands where the typed one is', async ({ page }) => {
  await stand(page, '/?tab#edit/new')
  const both = page.locator('.text.secret')
  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    for (const typed of ['123456-234567-345678-456789-567890-678901-789012-890123', 'https://shop.example/one/two?three=4&five=6#seven-8.nine/10']) {
      await fill(page, 'Password', typed)
      const pictures: Buffer[] = []
      for (const layer of ['div', 'textarea']) {
        await both.evaluate((both, layer) => {
          ;(document.activeElement as HTMLElement).blur()
          for (const one of both.querySelectorAll<HTMLElement>('i, textarea')) one.style.color = 'inherit'
          for (const one of both.querySelectorAll<HTMLElement>('div, textarea')) one.style.opacity = one.matches(layer) ? '1' : '0'
        }, layer)
        pictures.push(await both.screenshot())
      }
      expect(await changed(page, ...pictures), `${typed} at ${width}`).toBeLessThan(100)
    }
  }

  await page.setViewportSize({ width: 390, height: 800 })
  await fill(page, 'Password', 'rinse rifling suave wrecking fragility uncombed')
  const lines = await both.evaluate((both) => {
    const words = new Range()
    const text = both.querySelector('div')!.firstChild as Text
    return [...text.data.matchAll(/\S+/g)].map(([word], at, all) => {
      words.setStart(text, all[at]!.index)
      words.setEnd(text, all[at]!.index + word.length)
      return words.getClientRects().length
    })
  })
  expect(lines, 'whoever writes words down sees each in one piece').toEqual([1, 1, 1, 1, 1, 1])
})

test('every row comes into sight, and what begins like the search is the first', async ({ page }) => {
  const many = Object.fromEntries(Array.from({ length: 250 }, (_, at) => [`many ${at}`, { name: `Login ${at}`, password: 'made up' }]))
  await stand(page, '/?tab', { ...LOGINS, ...many })
  await expect(async () => {
    await page.locator('main').evaluate((main) => main.scrollTo(0, main.scrollHeight))
    await expect(names(page).last()).toHaveText('Wi-Fi', { timeout: 200 })
    await expect(names(page).last()).toBeInViewport({ timeout: 200 })
  }).toPass()
  await expect(names(page)).toHaveCount(264)
  await names(page).last().click()
  await expect(title(page)).toHaveText('Wi-Fi')
  await page.goBack()
  await expect(names(page).last(), 'the list is where it was').toBeInViewport()
  await search(page).fill('mail')
  await expect(names(page)).toHaveText(['Mail', 'Electricity', 'Trains'])
})

test('the choices of this browser stay', async ({ page }) => {
  await stand(page, '/?tab#settings')
  await page.getByRole('switch', { name: 'Offer to save' }).uncheck()
  await page.getByRole('combobox', { name: 'Lock after' }).selectOption('1 hour')
  await expect(page.getByText('Never on news.example')).toBeVisible()
  await press(page, 'Remove news.example')
  await expect(page.getByText('Never on')).toBeHidden()
  await page.reload()
  await expect(page.getByRole('switch', { name: 'Offer to save' })).not.toBeChecked()
  await expect(page.getByRole('switch', { name: 'Icon in login fields' })).toBeChecked()
  await expect(page.getByRole('combobox', { name: 'Lock after' })).toHaveValue('60')
  await expect(page.getByText('Never on')).toBeHidden()
  await page.getByRole('combobox', { name: 'Lock after' }).selectOption('Browser closes')
  await page.reload()
  await expect(page.getByRole('combobox', { name: 'Lock after' })).toHaveValue('')
  await press(page, 'Back')
  await expect(search(page), 'the way back for somebody whom the popup sent here').toBeVisible()
})
