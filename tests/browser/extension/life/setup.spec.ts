import { test } from '@playwright/test'

import { expect, inBoth, PASSWORD, type Rig } from './rig'

const steps = async ({ own }: Rig) => (await own.text()).split('\n').map((line) => line.trim()).filter(Boolean)

inBoth((rig, name) => {
  test('what is left to do in this browser, until it is done', async () => {
    const { own, inside, originOf, pin } = rig()
    const [turnOff, box] = [name === 'chrome' ? `Turn off Chrome's password saving` : `Turn off Firefox's password saving`, 'Press Keep Tabs Hidden']
    await expect.poll(own.text).toContain('Create a vault')
    await own.press('Create a vault')
    await own.type('Main password', PASSWORD)
    await own.type('Again', PASSWORD)
    await own.press('Create')
    await expect.poll(() => steps(rig())).toEqual(['Vault', turnOff, name === 'chrome' ? 'Pin Vault' : box, 'Import', 'Sync', 'Done'])
    const [html, body] = await inside('[document.documentElement, document.body].map((one) => getComputedStyle(one).fontSize)')
    expect(body, 'as large as the screens have it').toBe(html)
    const saves = 'chrome.privacy.services.passwordSavingEnabled.get({}).then(({ value }) => value)'
    await own.press(turnOff)
    await expect.poll(own.text).not.toContain(turnOff)
    expect(await inside(saves)).toBe(false)

    if (name === 'chrome') {
      await pin!()
      await expect.poll(own.text).not.toContain('Pin Vault')
    } else {
      await inside(`chrome.tabs.create({ active: false, url: '${originOf('vault.fkn.app')}/carry/' }).then(({ id }) => chrome.tabs.hide(id))`)
      await expect.poll(own.text).not.toContain(box)
    }
    await own.press('Done')
    await expect.poll(own.text).toContain('No logins yet')
  })

  test('the shortcut is free in this browser', async () => {
    const [{ shortcut }] = await rig().inside('chrome.commands.getAll()')
    const isMac = process.platform === 'darwin'
    // Firefox tells it as the manifest has it, and takes it for Command on a Mac
    expect(shortcut).toBe(name === 'chrome' ? (isMac ? '⇧⌘Y' : 'Ctrl+Shift+Y') : process.platform === 'linux' ? 'Ctrl+Shift+U' : 'Ctrl+Shift+Y')
  })
}, true)
