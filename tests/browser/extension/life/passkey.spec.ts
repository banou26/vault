import { expect, test } from '@playwright/test'

import { addKey } from '../../hands'
import { openChromium } from '../chromium'
import { inBoth, PASSWORD, type Rig } from './rig'

const form = '<form action="/in" method="post"><input name="email"><input type="password"><button>Sign in</button></form>'

/** A locked vault with a passkey, whose background was stopped, and a sign-in page in front. */
const begin = async ({ ask, inside, own, sleep, touch, visit, originOf }: Rig) => {
  await touch('fine')
  await ask('create', PASSWORD)
  await ask('set', 'one', { name: 'Shop', username: 'ada', password: 'secret', [`site ${originOf('shop.example')}`]: true })
  await expect.poll(own.text).toContain('ada')
  await own.press('Settings')
  await expect.poll(own.text).toContain('Unlock with a passkey')
  await own.type('Unlock with a passkey', '')
  await expect.poll(async () => (await ask('status')).value.passkey).toBeTruthy()
  await ask('lock')
  const page = await visit(form)
  // Chrome would show this one when the tab of the passkey goes
  await inside(`chrome.tabs.create({ openerTabId: ${page.id}, active: false }).then(() => {})`)
  await sleep()
  return page
}
const openTabs = ({ inside }: Rig) => inside('chrome.tabs.query({}).then(({ length }) => length)')
const inFront = ({ inside }: Rig) => inside('chrome.tabs.query({ active: true, currentWindow: true }).then(([{ id }]) => id)')

inBoth((rig, name) => {
  test('from the popup to the passkey, back to the page, and the popup goes on there', async () => {
    const { ask, popup, touch } = rig()
    const page = await begin(rig())
    const before = await openTabs(rig())
    for (const how of ['NotAllowedError', 'fine', 'fine'] as const) {
      await touch(how)
      await popup.open()
      await expect.poll(popup.text).toContain('Use a passkey')
      await popup.press('Use a passkey')
      if (how !== 'fine') {
        await expect.poll(async () => [await popup.isOpen(), await openTabs(rig()), await inFront(rig())]).toEqual([false, before, page.id])
        expect((await ask('status')).value.open).toBe(false)
        continue
      }
      await expect.poll(popup.text).toContain('ada')
      expect([await openTabs(rig()), await inFront(rig())]).toEqual([before, page.id])
      await popup.send()
      await expect.poll(page.values).toEqual(['ada', 'secret'])
      await expect.poll(popup.isOpen).toBe(false)
      await page.go(page.address(form))
      await ask('lock')
    }
  })

  test('the same from a small window, which a website opened for itself', async () => {
    const { popup, visit } = rig()
    await begin(rig())
    const page = await visit(form, { window: { type: 'popup' } })
    await page.press('input')
    await page.pressIcon()
    const small = await popup.findWindow()
    await expect.poll(small.text).toContain('Use a passkey')
    await small.press('Use a passkey')
    await expect.poll(async () => (await popup.findWindow()).text()).toContain('ada')
    await (await popup.findWindow()).press('Shop')
    await expect.poll(page.values).toEqual(['ada', 'secret'])
  })

  if (name === 'chrome') test('the tab that asks has nothing but the name, leaves alone who went elsewhere, and stays when the page is gone', async () => {
    const { ask, documents, inside, popup, sleep, touch, visit } = rig()
    const page = await begin(rig())
    await touch('late')
    const tab = async () => (await documents()).find(({ url }) => url.includes('tab.html?'))
    const text = async (): Promise<string> => (await tab())?.evaluate('document.body.innerText')
    const start = async () => {
      await popup.open()
      await expect.poll(popup.text).toContain('Use a passkey')
      await popup.press('Use a passkey')
      await expect.poll(text).toBe('Vault')
    }
    const answer = async () => (await tab())!.evaluate(`void dispatchEvent(new Event('touch'))`)

    await start()
    const elsewhere = await visit('<h1>News</h1>')
    await sleep()
    await answer()
    await expect.poll(tab).toBeUndefined()
    expect([(await ask('status')).value.open, await inFront(rig()), await popup.isOpen()]).toEqual([true, elsewhere.id, false])

    await ask('lock')
    await page.show()
    await start()
    await inside(`chrome.tabs.remove(${page.id})`)
    await answer()
    await expect.poll(text).toContain('ada')
    expect((await tab())!.url, 'it asks once, also when it is opened again').not.toContain('passkey')
  })
})

// Chromium's own key works in a single tab, so above there is a stand-in, which takes the name of any website and needs no press
test('Chromium lets the extension use the name of our website, and answers its tab without a press', async () => {
  const { page, close } = await openChromium({ build: 'build/life-chrome' })
  try {
    const [own, other] = [await page('tab.html'), await page('tab.html')]
    const ask = (call: string, ...given: unknown[]) => other.evaluate((message) => chrome.runtime.sendMessage(message), { call, given })
    await addKey(own)
    await ask('create', PASSWORD)
    await own.bringToFront()
    await own.getByRole('button', { name: 'Settings' }).click()
    const passkey = own.getByRole('switch', { name: 'Unlock with a passkey' })
    await passkey.click()
    await expect(passkey).toBeChecked()

    await ask('lock')
    const from = await other.evaluate(() => chrome.tabs.getCurrent().then((tab) => tab!.id))
    // it can close before it has loaded to the end
    await own.goto(new URL(`tab.html?${from}#passkey`, own.url()).href).catch(() => {})
    await expect.poll(() => own.isClosed()).toBe(true)
    expect((await ask('status')).value.open).toBe(true)
  } finally {
    await close()
  }
})
