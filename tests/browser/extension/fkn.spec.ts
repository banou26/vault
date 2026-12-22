import { execFileSync } from 'node:child_process'

import { expect, test } from '@playwright/test'

import { openChromium } from './chromium'
import { openFirefox } from './firefox'
import { openNetwork } from './network'

// The way to FKN in the real browsers, and against the live fkn.app. Nobody signs in here: tests/signed-in does that on a copy of FKN

const site = 'https://vault.fkn.app/carry/'

/** `open` is the pages of ours that are loaded, seen or not, and `card` runs something in FKN's frame of the page where a person signs in. */
const launch = {
  chrome: async (proxy: number) => {
    const { context, page, close } = await openChromium({ build: 'build/test-chrome', proxy })
    const popup = await page('popup.html')
    // from a page that stays when the extension is loaded again
    const browser = await context.newCDPSession(context.pages()[0]!)
    return {
      evaluate: (expression: string): Promise<any> => popup.evaluate(expression),
      // a page is in this list twice, once as its tab
      open: async () => [...new Set((await browser.send('Target.getTargets', { filter: [{}] })).targetInfos.map(({ url }) => url).filter((url) => url.startsWith(site)))],
      card: async (expression: string): Promise<any> => {
        const page = context.pages().find((page) => page.url() === `${site}#sign-in`)
        return page?.frames()[1]?.evaluate(expression)
      },
      close,
    }
  },
  firefox: async (proxy: number) => {
    // shorter than FKN may take, so that a background that does not stay awake is noticed
    const { send, page, close } = await openFirefox({ build: 'build/test-firefox', proxy, more: { 'extensions.background.idle.timeout': 20_000 } })
    const { evaluate } = await page('popup.html')
    const pages = async (): Promise<{ url: string, children: { context: string }[] }[]> => (await send('browsingContext.getTree')).contexts
    return {
      evaluate,
      open: async () => (await pages()).map(({ url }) => url).filter((url) => url.startsWith(site)),
      card: async (expression: string) => {
        const context = (await pages()).find(({ url }) => url === `${site}#sign-in`)?.children[0]?.context
        return context && (await send('script.evaluate', { expression, target: { context }, awaitPromise: true })).result.value
      },
      close,
    }
  },
}

const signedOut = { value: { state: 'signed out', version: null } }
const silent = { value: { state: 'silent', version: null } }

type Extension = Awaited<ReturnType<(typeof launch)[keyof typeof launch]>>

/** Has the background do something, and gives a way to look what came of it. */
const start = async ({ evaluate }: Extension, ...asked: [name: string, ...unknown[]]) => {
  const id = crypto.randomUUID()
  await evaluate(`chrome.runtime.sendMessage(${JSON.stringify([id, ...asked])})`)
  return () => evaluate(`chrome.storage.session.get('${id}').then((all) => all['${id}'])`)
}
const outcome = async (came: () => Promise<any>) => {
  // FKN gets half a minute for an answer
  await expect.poll(came, { timeout: 40_000 }).toBeTruthy()
  return came()
}

for (const name of ['chrome', 'firefox'] as const) {
  test.describe(name, () => {
    let network: Awaited<ReturnType<typeof openNetwork>>
    let extension: Extension
    test.setTimeout(90_000)
    test.beforeAll(() => {
      execFileSync('npx', ['vp', 'build', '--config', 'tests/browser/extension/build.ts', '--mode', name], { stdio: 'ignore' })
    })
    test.beforeEach(async () => {
      network = await openNetwork()
      extension = await launch[name](network.port)
      // keeps the window open when the page of the extension goes, and is the wrong one to come back to after signing in
      await extension.evaluate('chrome.tabs.create({ active: false }).then(() => {})')
      await outcome(await start(extension, 'create', 'correct horse battery staple'))
    })
    test.afterEach(async () => {
      await extension.close()
      network.close()
    })

    test('nobody is signed in, and nothing stays open', async () => {
      expect(await outcome(await start(extension, 'sync'))).toEqual(signedOut)
      expect(await extension.open()).toEqual([])
      // the second begins in the middle of the first
      const sync = await start(extension, 'sync')
      await extension.evaluate('new Promise((done) => setTimeout(done, 150))')
      const other = await start(extension, 'other', 'its password')
      expect(await outcome(sync)).toEqual(signedOut)
      expect(await outcome(other)).toEqual({ error: 'Error: signed out' })
      await expect.poll(extension.open).toEqual([])
    })

    test('FKN does not answer', async () => {
      network.silent.push('fkn.app')
      expect(await outcome(await start(extension, 'sync'))).toEqual(silent)
      await expect.poll(extension.open).toEqual([])
    })

    test('the website does not answer, and later it does', async () => {
      network.gone.push('vault.fkn.app')
      expect(await outcome(await start(extension, 'sync'))).toEqual(silent)
      network.gone.pop()
      expect(await outcome(await start(extension, 'sync'))).toEqual(signedOut)
      await expect.poll(extension.open).toEqual([])
    })

    test('the extension is loaded again in the middle, as an update does it, and its page goes', async () => {
      network.silent.push('fkn.app')
      await start(extension, 'sync')
      // before our script is at work Chrome ends the page itself, but only after its minute
      await expect.poll(() => network.asked).toContain('fkn.app')
      expect(await extension.open()).toHaveLength(1)
      await start(extension, 'reload').catch(() => {})
      await expect.poll(extension.open).toEqual([])
    })

    test('signing in opens a tab, which closes by itself and gives back the one before', async () => {
      const inFront = () => extension.evaluate('chrome.tabs.getCurrent().then(({ active }) => active)')
      expect(await inFront()).toBe(true)
      const came = await start(extension, 'signIn')
      await expect.poll(() => extension.card('document.body.innerText'), { timeout: 15_000 }).toContain('Connect your account')
      expect([await inFront(), !!(await came())]).toEqual([false, false])
      // the page may be gone before this has answered
      await extension.card(`document.querySelector('button[title="Dismiss"]').click()`).catch(() => {})
      await outcome(came)
      expect([await inFront(), await extension.open()]).toEqual([true, []])
    })

    if (name === 'firefox') {
      const hidden = (): Promise<{ id: number, discarded: boolean, incognito: boolean }[]> => extension.evaluate('browser.tabs.query({ hidden: true })')

      test('one hidden tab is kept and unloaded, also when an error stood in it', async () => {
        network.gone.push('vault.fkn.app')
        expect(await outcome(await start(extension, 'sync'))).toEqual(silent)
        const [tab] = await hidden()
        expect(tab?.discarded).toBe(true)
        network.gone.pop()
        for (const _ of [1, 2]) {
          expect(await outcome(await start(extension, 'sync'))).toEqual(signedOut)
          expect((await hidden()).map(({ id, discarded }) => [id, discarded])).toEqual([[tab?.id, true]])
        }
      })

      test('without the permission for the website it leaves no tab behind', async () => {
        const count = () => extension.evaluate('browser.tabs.query({}).then(({ length }) => length)')
        const before = await count()
        await extension.evaluate(`browser.permissions.remove({ origins: ['${site}*'] })`)
        expect(await outcome(await start(extension, 'sync'))).toEqual(silent)
        expect(await count()).toBe(before)
      })

      test('a private window in front, where nobody is ever signed in, is left alone', async () => {
        await extension.evaluate('browser.windows.create({ incognito: true }).then(() => {})')
        expect(await outcome(await start(extension, 'sync'))).toEqual(signedOut)
        expect((await hidden()).map(({ incognito }) => incognito)).toEqual([false])
        await start(extension, 'signIn')
        await expect.poll(extension.open).toEqual([`${site}#sign-in`])
        const [tab] = await extension.evaluate(`browser.tabs.query({ url: '${site}*', hidden: false })`)
        expect(tab.incognito).toBe(false)
        expect(await extension.evaluate(`browser.windows.get(${tab.windowId}).then(({ focused }) => focused)`)).toBe(true)
      })
    }
  })
}
