import { execFileSync } from 'node:child_process'

import { expect, test } from '@playwright/test'

import { openDevice } from './device'
import { openNetwork } from './network'

// The way to FKN in the real browsers, and against the live fkn.app. Nobody signs in here: tests/signed-in does that on a copy of FKN

const signedOut = { value: { state: 'signed out', version: null } }
const silent = { value: { state: 'silent', version: null } }

for (const name of ['chrome', 'firefox'] as const) {
  test.describe(name, () => {
    let network: Awaited<ReturnType<typeof openNetwork>>
    let device: Awaited<ReturnType<typeof openDevice>>
    test.setTimeout(90_000)
    test.beforeAll(() => {
      execFileSync('npx', ['vp', 'build', '--config', 'tests/browser/extension/build.ts', '--mode', name], { stdio: 'ignore' })
    })
    test.beforeEach(async () => {
      network = await openNetwork()
      device = await openDevice(name, network)
      // keeps the window open when the page of the extension goes, and is the wrong one to come back to after signing in
      await device.evaluate('chrome.tabs.create({ active: false }).then(() => {})')
      await device.ask('create', 'correct horse battery staple')
    })
    test.afterEach(async () => {
      await device.close()
      network.close()
    })

    test('nobody is signed in, and nothing stays open', async () => {
      expect(await device.ask('sync')).toEqual(signedOut)
      expect(await device.open()).toEqual([])
      // the second begins in the middle of the first
      const sync = device.ask('sync')
      await new Promise((done) => setTimeout(done, 150))
      expect(await device.ask('other', 'its password')).toEqual({ error: 'Error: signed out' })
      expect(await sync).toEqual(signedOut)
      await expect.poll(device.open).toEqual([])
    })

    test('FKN does not answer, and a tab for signing in says so', async () => {
      network.silent.push('fkn.app')
      device.ask('signIn').catch(() => {})
      expect(await device.ask('sync')).toEqual(silent)
      const said = async () => (await device.documents()).find(({ url }) => url.endsWith('/carry/#sign-in'))?.evaluate('document.body.innerText')
      await expect.poll(said).toBe('FKN was not reached')
      expect(await device.open()).toEqual(['https://vault.fkn.app/carry/#sign-in'])
    })

    test('the website does not answer, and later it does', async () => {
      network.gone.push('vault.fkn.app')
      expect(await device.ask('sync')).toEqual(silent)
      network.gone.pop()
      expect(await device.ask('sync')).toEqual(signedOut)
      await expect.poll(device.open).toEqual([])
    })

    test('the extension is loaded again in the middle, as an update does it, and its page goes', async () => {
      network.silent.push('fkn.app')
      device.ask('sync').catch(() => {})
      // before our script is at work Chrome ends the page itself, but only after its minute
      await expect.poll(() => network.asked).toContain('fkn.app')
      expect(await device.open()).toHaveLength(1)
      device.ask('reload').catch(() => {})
      await expect.poll(device.open).toEqual([])
    })

    test('signing in opens a tab, which closes by itself and gives back the one before', async () => {
      const inFront = () => device.evaluate('chrome.tabs.getCurrent().then(({ active }) => active)')
      const card = async () => (await device.documents()).find(({ url }) => url.startsWith('https://fkn.app/'))
      // makes the hidden tab. A new tab during the sign-in, and Firefox forgets which one was before
      expect(await device.ask('sync')).toEqual(signedOut)
      expect(await inFront()).toBe(true)
      let over = false
      const signIn = device.ask('signIn').finally(() => (over = true))
      await expect.poll(async () => (await card())?.evaluate('document.body.innerText'), { timeout: 15_000 }).toContain('Connect your account')
      // a sync at the same time has a page of its own
      expect(await device.ask('sync')).toEqual(signedOut)
      expect([await inFront(), over]).toEqual([false, false])
      // FKN takes no press in the first moment of its card
      await expect(async () => {
        await (await card())?.press('Dismiss')
        expect(over).toBe(true)
      }).toPass({ timeout: 15_000 })
      await signIn
      expect([await inFront(), await device.open()]).toEqual([true, []])
    })

    if (name === 'chrome') {
      test('no other page of the extension that calls the background is taken for this one', async () => {
        await device.evaluate(`void setInterval(() => chrome.runtime.connect({ name: 'another' }), 5)`)
        expect(await device.ask('sync')).toEqual(signedOut)
      })
    }

    if (name === 'firefox') {
      const hidden = (): Promise<{ id: number, discarded: boolean, incognito: boolean }[]> => device.evaluate('browser.tabs.query({ hidden: true })')
      const goTo = (id?: number) => device.evaluate(`browser.tabs.update(${id}, { active: true }).then(() => {})`)

      test('one hidden tab is kept and unloaded, also after an error in it, and after the person went to it', async () => {
        const before = await device.evaluate('browser.tabs.getCurrent()')
        network.gone.push('vault.fkn.app')
        expect(await device.ask('sync')).toEqual(silent)
        const [tab] = await hidden()
        expect(tab?.discarded).toBe(true)
        network.gone.pop()
        const works = async () => {
          expect(await device.ask('sync')).toEqual(signedOut)
          expect((await hidden()).map(({ id, discarded }) => [id, discarded])).toEqual([[tab?.id, true]])
        }
        await works()
        await goTo(tab?.id)
        // while it comes back it has no address for some milliseconds, and nobody would know it as ours
        const back = `browser.tabs.get(${tab?.id}).then(({ discarded, status, url }) => !discarded && status === 'complete' && url)`
        await expect.poll(() => device.evaluate(back)).toContain('/carry/')
        await goTo(before.id)
        await works()
      })

      test('a hidden tab that goes elsewhere in the middle of a sync ends that one, and not the next', async () => {
        network.silent.push('fkn.app')
        const sync = device.ask('sync')
        await expect.poll(() => network.asked).toContain('fkn.app')
        await device.evaluate(`browser.tabs.update(${(await hidden())[0]?.id}, { url: 'https://vault.fkn.app/' }).then(() => {})`)
        expect(await sync).toEqual(silent)
        network.silent.pop()
        expect(await device.ask('sync')).toEqual(signedOut)
      })

      test('without the permission for the website it leaves no tab behind', async () => {
        const count = () => device.evaluate('browser.tabs.query({}).then(({ length }) => length)')
        const before = await count()
        await device.evaluate('browser.permissions.getAll().then(({ origins }) => browser.permissions.remove({ origins }))')
        expect(await device.ask('sync')).toEqual(silent)
        expect(await count()).toBe(before)
      })

      test('a private window in front, where nobody is ever signed in, is left alone', async () => {
        // with a tab in it from a time when no other window was open
        await device.evaluate(`browser.windows.create({ incognito: true }).then(({ id: windowId }) =>
          browser.tabs.create({ windowId, url: 'https://vault.fkn.app/carry/#' + location.hostname, active: false, discarded: true })).then(() => {})`)
        expect(await device.ask('sync')).toEqual(signedOut)
        expect((await hidden()).map(({ incognito }) => incognito)).toEqual([false])
        device.ask('signIn').catch(() => {})
        await expect.poll(device.open).toEqual(['https://vault.fkn.app/carry/#sign-in'])
        const [tab] = await device.evaluate(`browser.tabs.query({ url: 'https://vault.fkn.app/carry/*', hidden: false })`)
        expect(tab.incognito).toBe(false)
        expect(await device.evaluate(`browser.windows.get(${tab.windowId}).then(({ focused }) => focused)`)).toBe(true)
      })
    }
  })
}
