import { expect, test } from '@playwright/test'

import { inBoth, PASSWORD, type Rig } from './rig'

const wait = (time: number) => new Promise((done) => setTimeout(done, time))
const steps = async ({ own }: Rig) => (await own.text()).split('\n').map((line) => line.trim()).filter(Boolean)

inBoth((rig, name) => {
  test('what is left to do in this browser, until it is done', async () => {
    const { own, inside, originOf, pin } = rig()
    const [turnOff, box] = [name === 'chrome' ? `Turn off Chrome's password saving` : `Turn off Firefox's password saving`, 'Press Keep Tabs Hidden']
    await expect.poll(own.text).toContain('Agree')
    await own.press('Agree')
    await own.press('Create a vault')
    await own.type('Main password', PASSWORD)
    await own.type('Again', PASSWORD)
    await own.press('Create')
    await expect.poll(() => steps(rig())).toEqual(['Vault', turnOff, name === 'chrome' ? 'Pin Vault' : box, 'Import', 'Sync', 'Done'])
    // Chrome gives the body of an extension's page three quarters of the size
    expect(await inside(`parseFloat(getComputedStyle(document.querySelector('.app')).fontSize)`)).toBeGreaterThanOrEqual(15)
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

  if (name === 'firefox') test('it does not ask whether it should keep the main password', async () => {
    const { own, visit, inWindow } = rig()
    // the driver switches it off
    await inWindow!(`Services.prefs.setBoolPref('signon.rememberSignons', true)`)
    const asks = () => inWindow!(`PopupNotifications.getNotification('password', gBrowser.selectedBrowser)?.dismissed === false`)
    await expect.poll(own.text).toContain('Agree')
    await own.press('Agree')
    await own.press('Create a vault')
    await own.type('Main password', PASSWORD)
    await own.type('Again', PASSWORD)
    await own.press('Create')
    await expect.poll(own.text).toContain('Import')
    await wait(2000)
    expect(await asks()).toBe(false)
    const page = await visit('<form action="/in" method="post"><input name="email"><input type="password"><button>Sign in</button></form>')
    await page.fill({ '[name=email]': 'ada', '[type=password]': 'secret' })
    await page.press('button')
    await expect.poll(asks, 'as it asks on a website').toBe(true)
  })

  test('the shortcut is free in this browser', async () => {
    const [{ shortcut }] = await rig().inside('chrome.commands.getAll()')
    const isMac = process.platform === 'darwin'
    // Firefox tells it as the manifest has it, and takes it for Command on a Mac
    expect(shortcut).toBe(name === 'chrome' ? (isMac ? '⇧⌘Y' : 'Ctrl+Shift+Y') : process.platform === 'linux' ? 'Ctrl+Shift+L' : 'Ctrl+Shift+Y')
  })
}, true)
