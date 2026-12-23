import { test } from '@playwright/test'

import { expect, inBoth, PASSWORD } from './rig'

const form = '<form action="/in" method="post"><input name="email"><input type="password"><button>Sign in</button></form>'

const wait = (time: number) => new Promise((done) => setTimeout(done, time))

inBoth((rig, name) => {
  test('it locks once the picked time has passed without use, also when the background was stopped', async () => {
    const { ask, inside, own, sleep } = rig()
    await ask('create', PASSWORD)
    const isOpen = async () => (await ask('status')).value.open
    await inside('chrome.storage.local.set({ lockAfter: 0.1 })')
    for (let presses = 0; presses < 5; presses += 1) {
      await inside(`dispatchEvent(new KeyboardEvent('keydown'))`)
      await wait(2000)
    }
    expect(await isOpen()).toBe(true)
    await sleep()
    await expect.poll(own.text).toContain('Unlock')
    expect([await isOpen(), await inside('chrome.storage.session.get()')]).toEqual([false, {}])
  })

  test('an edit that is not finished waits for the next popup', async () => {
    const { ask, own, popup, visit, originOf } = rig()
    await ask('create', PASSWORD)
    const page = await visit(form)
    await popup.open()
    await expect.poll(popup.text).toContain('No logins yet')
    await popup.press('New login')
    await expect.poll(popup.text).toContain('Username')
    await popup.type('Username', 'ada')
    await popup.close()
    await expect.poll(popup.isOpen).toBe(false)
    await own.press('New login')
    await expect.poll(own.text).toContain('Username')
    await own.type('Username', 'eve')
    await page.show()
    await popup.open()
    await expect.poll(popup.text).toContain('Save and fill')
    await popup.press('Save and fill')
    await expect.poll(page.values, 'and not the one of the tab').toEqual(['ada', expect.stringMatching(/^.{20}$/)])
    const [username, password] = await page.values()
    expect((await ask('list')).value).toMatchObject([{ fields: { username, password, [`site ${originOf('shop.example')}`]: true } }])
  })

  // Chromium keeps its private windows from the scripts of a test
  if (name === 'firefox') test('a private window has the same vault, and adds to it', async () => {
    const { ask, popup, visit, originOf } = rig()
    const site = `site ${originOf('shop.example')}`
    await ask('create', PASSWORD)
    await ask('set', 'one', { username: 'ada', password: 'secret', [site]: true })
    const page = await visit(form, { window: { incognito: true } })
    await popup.open()
    await expect.poll(popup.text).toContain('ada')
    await popup.send()
    await expect.poll(page.values).toEqual(['ada', 'secret'])
    await page.fill({ '[type=password]': 'er' })
    await page.press('button')
    await expect.poll(popup.text).toContain('Update the password?')
    await popup.press('Update')
    await expect.poll(async () => (await ask('list')).value).toEqual([{ id: 'one', deleted: false, fields: { username: 'ada', password: 'secreter', [site]: true } }])
  })

  if (name === 'firefox') test('an update does not come in the middle of an edit', async () => {
    const { inWindow, sleep } = rig()
    const isLate = () => inWindow!(`ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs').AddonManagerPrivate.hasUpgradeListener('vault@fkn.app')`)
    await expect.poll(isLate).toBe(true)
    await sleep()
    expect(await isLate()).toBe(true)
  })

  test('after an update it is locked, and has all that it had', async () => {
    const { ask, own, popup, restart, visit, originOf } = rig()
    await ask('create', PASSWORD)
    await ask('set', 'one', { username: 'ada', password: 'secret', [`site ${originOf('shop.example')}`]: true })
    // a tab that is older than the extension's scripts
    const page = await visit(form)
    await restart()
    await expect.poll(own.text).toContain('Unlock')
    await page.show()
    await popup.open()
    await expect.poll(popup.text).toContain('Unlock')
    await popup.type('Main password', PASSWORD)
    await popup.press('Unlock')
    await expect.poll(popup.text).toContain('ada')
    await popup.send()
    await expect.poll(page.values).toEqual(['ada', 'secret'])
    await page.fill({ '[type=password]': 'er' })
    await page.press('button')
    await expect.poll(popup.text).toContain('Update the password?')
  })
})
