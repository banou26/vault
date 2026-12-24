import { expect, type Page } from '@playwright/test'

import { field, fill, lockWithPasskey, names, press, search, stand, test, title, unlock } from '../hands'
import { LOGINS } from '../logins'

test.use({ baseURL: 'http://localhost:4570' })
test.skip(({ browserName }) => browserName === 'webkit', 'Safari has no extension of ours')

const calls = (page: Page) => page.evaluate(() => standIn.calls)
/** What is in the vault, by its ids. */
const kept = (page: Page) =>
  page.evaluate(async () => Object.fromEntries((await standIn.vault.list()).filter(({ deleted }) => !deleted).map(({ id, fields }) => [id, fields])))
const row = (page: Page, name: string) => page.locator('.row', { has: page.getByText(name, { exact: true }) })

test('Enter fills only a login of exactly this address', async ({ page }) => {
  await stand(page, '/?popup')
  await expect(page.locator('h2')).toHaveText(['shop.example', 'Other addresses', 'All'])
  await expect(names(page)).toHaveText(['Shop', 'Shop, work', 'Shop seller', 'Bank', 'Cinema', /./, /./, /./, /./, /./, /./, /./, /./, /./])
  await expect(row(page, 'Shop seller')).toContainText('sell.shop.example, ada@work.example')
  await expect(search(page), 'also for those who only hear it').toHaveAccessibleDescription('Shop ada')
  await search(page).press('ArrowUp')
  await expect(search(page), 'nothing is above it').toBeFocused()
  await search(page).press('ArrowDown')
  await expect(row(page, 'Shop, work'), 'the first one is lit already').toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await search(page).press('Enter')
  await search(page).fill('seller')
  await expect(search(page), 'nothing is lit').toHaveAccessibleDescription('')
  await search(page).press('Enter')
  await row(page, 'Shop seller').click()
  await expect.poll(() => calls(page)).toEqual([['fill', LOGINS.shop], ['fill', LOGINS.seller]])
  expect((await kept(page)).seller, 'the person said that it belongs here').toEqual({ ...LOGINS.seller, 'site https://shop.example': true })
  expect((await kept(page)).shop).toEqual(LOGINS.shop)

  await search(page).fill('bank')
  await search(page).press('Enter')
  await expect(title(page), 'one of another website only opens').toHaveText('Bank')
  await expect(page.getByRole('button', { name: 'Fill' })).toBeHidden()
})

test('a page without a lock gets no login of the one with it', async ({ page }) => {
  await stand(page, '/?popup&page=http://shop.example')
  await expect(page.locator('h2')).toHaveText(['All'])
  await search(page).press('Enter')
  await row(page, 'Shop').click()
  await expect(title(page)).toHaveText('Shop')
  await expect(page.getByRole('button', { name: 'Fill' })).toBeHidden()
  expect(await calls(page)).toEqual([])
})

test('without a sign-in on the page a login opens', async ({ page }) => {
  await stand(page, '/?popup&kinds=')
  await search(page).press('Enter')
  await expect(title(page)).toHaveText('Shop')
  await expect(page.getByRole('button', { name: 'Fill' })).toBeHidden()
  await page.goto('/?popup')
  await press(page, 'Show Shop')
  await press(page, 'Fill')
  await expect.poll(() => calls(page)).toEqual([['fill', LOGINS.shop]])
})

test('a page that is gone is not filled, and the popup says so', async ({ page }) => {
  await stand(page, '/?popup')
  await page.evaluate(async () => {
    standIn.fills = false
    await standIn.vault.set('shop', { notes: 'Ring twice.\n'.repeat(40) })
  })
  await search(page).press('Enter')
  await expect(page.getByRole('status')).toHaveText('Not filled')
  await press(page, 'Show Shop')
  await press(page, 'Fill')
  await expect(page.getByRole('alert')).toHaveText('Not filled')
  await expect(page.getByRole('alert'), 'also below a long note').toBeInViewport()
  await press(page, 'Edit')
  await fill(page, 'Password', 'second')
  await press(page, 'Save and fill')
  await expect(page.getByRole('alert')).toHaveText('Not filled')
  await fill(page, 'Username', 'fern')
  await press(page, 'Save and fill')
  await expect.poll(async () => (await kept(page)).shop, 'what is changed after that counts too').toMatchObject({ username: 'fern', password: 'second' })
  const old = LOGINS.shop!.password
  await expect.poll(async () => (await calls(page)).slice(-2).map(([, , before]) => before), 'for a page that asks for it').toEqual([old, old])
})

test('an edit goes on after the popup closed, and is saved before it is filled', async ({ page }) => {
  await stand(page, '/?popup')
  await press(page, 'New login')
  await expect(field(page, 'Username')).toBeFocused()
  const password = await field(page, 'Password').inputValue()
  await page.goto('/?popup')
  await expect(field(page, 'Password'), 'it may be in use before anything is typed').toHaveValue(password)
  await page.keyboard.type('ada')
  await page.goto('/?popup')
  await expect(title(page)).toHaveText('New login')
  await expect(field(page, 'Username')).toHaveValue('ada')

  // the disk is full, and then there is room again
  await page.evaluate(() => {
    const { set } = standIn.vault
    standIn.vault.set = async () => {
      standIn.vault.set = async (...given) => {
        standIn.calls.push(['set'])
        return set(...given)
      }
      throw new Error('no room')
    }
  })
  await press(page, 'Save and fill')
  await expect(page.getByRole('alert')).toHaveText('Not saved')
  await expect(field(page, 'Username')).toHaveValue('ada')
  await press(page, 'Save and fill')
  const login = { name: 'shop.example', username: 'ada', password, 'site https://shop.example': true }
  await expect.poll(() => calls(page)).toEqual([['set'], ['fill', login, '']])
  expect(Object.values(await kept(page))).toContainEqual(login)
  expect(Object.keys(await kept(page)), 'one new login').toHaveLength(Object.keys(LOGINS).length + 1)

  await page.goto('/?popup')
  await expect(search(page), 'what is saved is no longer edited').toBeVisible()
  await press(page, 'New login')
  await press(page, 'Cancel')
  await page.goto('/?popup')
  await expect(search(page)).toBeVisible()
})

test('an edit goes on also after the vault was locked', async ({ page }) => {
  await stand(page, '/?popup')
  await press(page, 'New login')
  const password = await field(page, 'Password').inputValue()
  await page.evaluate(() => standIn.vault.lock())
  await page.goto('/?popup')
  await unlock(page)
  await expect(field(page, 'Password')).toHaveValue(password)
})

test('an unfinished login waits beside the page where it was begun', async ({ page }) => {
  await stand(page, '/?popup')
  await press(page, 'New login')
  const password = await field(page, 'Password').inputValue()
  await page.goto('/?popup&page=https://bank.example')
  await search(page).press('Enter')
  await expect.poll(() => calls(page)).toEqual([['fill', LOGINS.bank]])
  await press(page, 'New login')
  await expect(field(page, 'Website')).toHaveValue('https://bank.example')
  await expect(field(page, 'Password')).not.toHaveValue(password)
  await press(page, 'Cancel')
  await page.goto('/?popup&alone')
  await expect(search(page), 'nor where no website is').toBeVisible()
  await page.goto('/?popup')
  await expect(field(page, 'Password'), 'that website may have it already').toHaveValue(password)
  expect(await kept(page)).toEqual(LOGINS)
})

test('it offers to save what somebody typed', async ({ page }) => {
  const typed = { name: 'shop.example', username: 'ada', password: 'q8Xw-new-3Lm!', 'site https://shop.example': true }
  await stand(page, '/?popup&offer')
  await expect(title(page)).toHaveText('Save this login?')
  await press(page, 'Not now')
  await expect(search(page)).toBeVisible()
  expect(await calls(page)).toEqual([['decline', false], ['close']])
  await page.goto('/?popup&offer')
  await press(page, 'Never here')
  await expect(search(page)).toBeVisible()
  expect(await calls(page)).toEqual([['decline', true], ['close']])
  expect(await kept(page), 'nothing was saved').toEqual(LOGINS)
  await page.goto('/?popup&offer')
  await press(page, 'Save')
  await expect.poll(() => calls(page)).toEqual([['decline', false], ['close']])
  expect(await kept(page)).toEqual({ ...LOGINS, offered: typed })
})

test('it offers to update a password, and nothing else changes', async ({ page }) => {
  await stand(page, '/?popup&offer=shop')
  await expect(title(page)).toHaveText('Update the password?')
  await expect(page.getByRole('button', { name: 'Never here' })).toBeHidden()
  await press(page, 'Update')
  await expect.poll(() => calls(page)).toEqual([['decline', false], ['close']])
  expect(await kept(page)).toEqual({ ...LOGINS, shop: { ...LOGINS.shop, password: 'q8Xw-new-3Lm!' } })

  await page.evaluate(() => standIn.vault.set('shop', { name: null }))
  await page.goto('/?popup&offer=shop')
  await expect(page.locator('.row'), 'a login without a name has the one that the list shows').toHaveText('shop.exampleada')
})

test('everything else opens in the tab', async ({ page }) => {
  await page.goto('/?popup')
  await press(page, 'Create a vault')
  await press(page, 'Open my vault')
  expect(await calls(page)).toEqual([['openTab', '#create'], ['openTab', '#open']])
  await stand(page, '/?popup', {})
  await press(page, 'Settings')
  await press(page, 'Import')
  await press(page, 'Sync')
  expect(await calls(page)).toEqual([['openTab', '#settings'], ['openTab', '#import'], ['openTab', '#sync']])
  await expect(search(page), 'and the popup stays where it is').toBeVisible()
  await lockWithPasskey(page)
  await page.goto('/?popup')
  await press(page, 'Use a passkey')
  expect(await calls(page)).toEqual([['openTab', '#passkey']])
})
