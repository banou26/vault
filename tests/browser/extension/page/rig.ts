import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { expect, test } from '@playwright/test'
import { build } from 'vite-plus'

import type { Seen } from '../../../../src/extension/page/tab'
import { openChromium } from '../chromium'
import { openFirefox } from '../firefox'

type Evaluate = (expression: string, host?: string) => Promise<any>
/** A web page in a tab. `host` names a frame in it, and keys go to where the last press was. */
type Tab = {
  evaluate: Evaluate
  go: (url: string) => Promise<unknown>
  press: (x: number, y: number, host?: string) => Promise<unknown>
  touch: (x: number, y: number) => Promise<unknown>
  key: (key: string) => Promise<unknown>
  /** The system's colours in place of the page's, as in the high contrast of Windows. */
  forceColours: (on: boolean) => Promise<unknown>
}
/** Sends the background to sleep, as the browser does after 30 seconds. */
type Sleep = () => Promise<unknown>

// every name is this computer: Chromium asks Google about each password that a test signs in with
const chromium = async (build: string) => {
  const { context, page, close } = await openChromium({ build, args: ['--host-resolver-rules=MAP * 127.0.0.1'] })
  const wrap = (expression: string) => `(async () => ${expression})()`
  const inside = await page('test.html')
  const web = await context.newPage()
  const devtools = await context.newCDPSession(inside)
  await devtools.send('ServiceWorker.enable')
  const sleep: Sleep = () => devtools.send('ServiceWorker.stopAllWorkers')
  const frameOf = (host?: string) => (host ? web.frames().find((frame) => frame.url().includes(`//${host}`))! : web.mainFrame())
  const tab: Tab = {
    evaluate: async (expression, host) => frameOf(host).evaluate(wrap(expression)),
    // again when it was cut off by a form on its way
    go: (url) => expect(() => web.goto(url, { waitUntil: 'domcontentloaded' })).toPass(),
    press: async (x, y, host) => {
      const corner = host && (await (await frameOf(host).frameElement()).boundingBox())
      return web.mouse.click(x + (corner ? corner.x : 0), y + (corner ? corner.y : 0))
    },
    touch: (x, y) => web.touchscreen.tap(x, y),
    key: (key) => web.keyboard.press(key),
    forceColours: (on) => web.emulateMedia({ forcedColors: on ? 'active' : null }),
  }
  return { inside: (expression: string): Promise<any> => inside.evaluate(wrap(expression)), tab, sleep, close }
}

const KEYS: Record<string, string> = { Enter: '\uE007', Tab: '\uE004', Backspace: '\uE003' }

const firefox = async (build: string) => {
  const { send, evaluate, page, close } = await openFirefox({ build, prefs: { 'network.dns.forceResolve': '127.0.0.1' } })
  const inside = await page('test.html')
  const [{ context }] = (await send('browsingContext.getTree')).contexts
  const [{ context: window }] = (await send('browsingContext.getTree', { 'moz:scope': 'chrome' })).contexts
  const sleep: Sleep = () => evaluate(window, 'WebExtensionPolicy.getByID("vault@fkn.app").extension.terminateBackground()')
  const contextOf = async (host?: string) => {
    const [{ children }] = (await send('browsingContext.getTree', { root: context })).contexts
    return host ? children.find(({ url }: { url: string }) => url.includes(`//${host}`)).context : context
  }
  // a press on the page does not get into a frame of another website (162)
  let last = context
  const act = (type: string, actions: object[], pointerType = 'mouse') =>
    send('input.performActions', { context: last, actions: [{ type, id: type + pointerType, ...(type === 'pointer' && { parameters: { pointerType } }), actions }] })
  const press = (x: number, y: number, pointerType?: string) => {
    const move = { type: 'pointerMove', x: Math.round(x), y: Math.round(y) }
    return act('pointer', [move, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }], pointerType)
  }
  const tab: Tab = {
    evaluate: async (expression, host) => evaluate(await contextOf(host), expression),
    go: async (url) => {
      // the test build gives the keyboard to every page. The official one only to the tab in front, and there Tab can lead out of the page
      await evaluate(window, 'void (window.focus(), gBrowser.selectedTab = gBrowser.tabs[0], gBrowser.selectedBrowser.focus())')
      last = context
      await send('browsingContext.navigate', { context, url, wait: 'interactive' })
    },
    press: async (x, y, host) => {
      last = await contextOf(host)
      return press(x, y)
    },
    touch: (x, y) => press(x, y, 'touch'),
    key: (key) => act('key', ['keyDown', 'keyUp'].map((type) => ({ type, value: KEYS[key] ?? key }))),
    forceColours: (on) => evaluate(window, `Services.prefs.setIntPref('browser.display.document_color_use', ${on ? 2 : 0})`),
  }
  return { inside: inside.evaluate, tab, sleep, close }
}

const here = (name: string) => join(import.meta.dirname, name)
const bundle = (input: string, outDir: string, name: string) => {
  const rolldownOptions = { input: here(input), output: { entryFileNames: name } }
  return build({ configFile: false, logLevel: 'error', build: { outDir, emptyOutDir: false, target: 'esnext', rolldownOptions } })
}

export const STYLE = `<style>
  body { margin: 0; font: 15px system-ui }
  input { display: block; box-sizing: border-box; width: 260px; height: 38px; margin: 10px; padding: 0 12px }
  iframe { border: 0 }
</style>`

/** Answers `/any/path?<html>` with that html, under every name. */
const serve = async (folder: string) => {
  await bundle('react.mjs', folder, 'react.js')
  const scripts: Record<string, string> = {
    '/react.js': await readFile(join(folder, 'react.js'), 'utf8'),
    '/tools.js': await readFile(here('tools.js'), 'utf8'),
  }
  const server = createServer(({ url = '' }, response) => {
    const { pathname, search } = new URL(url, 'http://shop.example')
    if (scripts[pathname]) return response.setHeader('content-type', 'text/javascript').end(scripts[pathname])
    if (pathname === '/never') return
    response.setHeader('content-type', 'text/html; charset=utf-8')
    if (pathname.startsWith('/strict')) response.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; require-trusted-types-for 'script'")
    response.end(`<!doctype html><title>Shop</title>${STYLE}<script src="/tools.js"></script><body>${decodeURIComponent(search.slice(1))}`)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const stop = () => new Promise((done) => {
    server.close(done)
    server.closeAllConnections()
  })
  return { port: (server.address() as AddressInfo).port, stop }
}

/** The built extension, with the background of these tests and a page that stands in for the popup. */
const extend = async (folder: string, browser: 'chrome' | 'firefox') => {
  await cp(resolve(`build/${browser}`), folder, { recursive: true })
  await bundle('background.ts', folder, 'background.js')
  await bundle('popup.ts', folder, 'test.js')
  await writeFile(join(folder, 'test.html'), '<script type="module" src="test.js"></script>')
}

const start = async (browser: 'chrome' | 'firefox') => {
  const folder = await mkdtemp(join(tmpdir(), 'vault-page-'))
  await extend(folder, browser)
  const { port, stop } = await serve(folder)
  const { inside, tab, sleep, close } = await (browser === 'chrome' ? chromium : firefox)(folder)

  const address = (html: string, { host = 'shop.example', path = '/' } = {}) => `http://${host}:${port}${path}?${encodeURIComponent(html)}`
  const popup = (expression: string) =>
    inside(`(async (tab) => ${expression})((await chrome.tabs.query({})).find(({ url }) => url?.startsWith('http://')).id)`)
  /** Presses the middle of an element. */
  const press = async (selector: string, host?: string) => {
    const [x, y] = await tab.evaluate(`middle(${JSON.stringify(selector)})`, host)
    await tab.press(x, y, host)
  }
  return {
    ...tab,
    address,
    press,
    pressAt: tab.press,
    touchAt: tab.touch,
    /** Looks into the icon, as only an extension can. */
    peek: (expression: string) =>
      popup(`(await chrome.scripting.executeScript({ target: { tabId: tab }, func: () => {
        const host = document.querySelector('vault-icon')
        const button = (chrome.dom?.openOrClosedShadowRoot(host) ?? host.openOrClosedShadowRoot).firstChild
        return ${expression}
      } }))[0].result`),
    open: (html: string, options?: { host?: string, path?: string }) => tab.go(address(html, options)),
    type: async (text: string) => {
      for (const key of text) await tab.key(key)
    },
    look: (): Promise<Seen[]> => popup('await look(tab)'),
    fill: (seen: Seen, site: string, values: object): Promise<string[]> => popup(`await fill(...${JSON.stringify([seen, site, values])})`),
    heard: () => inside('(await chrome.storage.session.get({ heard: [] })).heard'),
    inside,
    sleep,
    close: async () => {
      await close()
      await stop()
      await rm(folder, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}

export type Rig = Awaited<ReturnType<typeof start>>

/** The same tests in both browsers. */
export const inBoth = (tests: (rig: () => Rig) => void) => {
  for (const [name, browser] of [['Chromium', 'chrome'], ['Firefox', 'firefox']] as const) {
    test.describe(name, () => {
      let rig: Rig
      test.beforeAll(async () => { rig = await start(browser) })
      test.afterAll(() => rig?.close())
      tests(() => rig)
    })
  }
}
