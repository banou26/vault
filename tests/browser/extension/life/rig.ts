import { execFileSync } from 'node:child_process'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'

import { expect as quick, test } from '@playwright/test'

import { openChromium } from '../chromium'
import { openFirefox } from '../firefox'

/** The browser starts the background and draws a popup for most of these. */
export const expect = quick.configure({ timeout: 15_000 })

type Evaluate = (expression: string) => Promise<any>
/** A page in a tab, with a real mouse and real keys. */
type Tab = { evaluate: Evaluate, go: (url: string) => Promise<unknown>, press: (x: number, y: number) => Promise<unknown>, type: (text: string) => Promise<unknown> }
type Browser = {
  /** Every document that is open, in tabs and in frames. */
  documents: () => Promise<{ url: string, evaluate: Evaluate }[]>
  /** The tab whose address begins like that, once it is there. */
  find: (url: string) => Promise<Tab>
  /** Opens another tab of the extension, once it runs again. */
  openOwn: () => Promise<unknown>
  /** Stops the background, as the browser does after 30 seconds. */
  sleep: () => Promise<unknown>
  /** Runs in the open popup, whose window is `view`, also in a private window. There no other page of the extension gets to it. */
  inPopup?: Evaluate
  /** Puts the button beside the address, as a person does in Chromium. In Firefox it is there by itself. */
  pin?: () => Promise<unknown>
  /** Whether an update waits for the next start of the browser. Only Firefox tells. */
  isUpdateLate?: () => Promise<boolean>
  /** A picture of the open popup, as base64. */
  shoot: () => Promise<string>
  close: () => Promise<void>
}

export const ENTER = '\uE007'
export const PASSWORD = 'correct horse battery staple'
/** What stands in the fields of a page. */
export const VALUES = `[...document.querySelectorAll('input')].map(({ value }) => value)`

type Options = {
  /** For Chromium. */
  args?: string[]
  /** For Firefox. */
  prefs?: object
  /** Nobody can press the browser's own question in a test, so it has its answer already. */
  isAllowed?: boolean
}

const chromium = async ({ args = [], isAllowed }: Options): Promise<Browser> => {
  let build = 'build/life-chrome'
  if (isAllowed) {
    cpSync(build, (build += '-allowed'), { recursive: true })
    const manifest = JSON.parse(readFileSync(`${build}/manifest.json`, 'utf8'))
    writeFileSync(`${build}/manifest.json`, JSON.stringify({ ...manifest, permissions: [...manifest.permissions, ...manifest.optional_permissions], optional_permissions: [] }))
  }
  const { context, documents, page, close } = await openChromium({ build, args: ['--host-resolver-rules=MAP * 127.0.0.1', '--ignore-certificate-errors', ...args] })
  const session = await context.newCDPSession(context.pages()[0]!)
  await session.send('ServiceWorker.enable')
  const change = async (expression: string) => {
    const list = await context.newPage()
    await list.goto('chrome://extensions')
    await list.evaluate(`(async ({ developerPrivate }) => { ${expression} })(chrome)`)
    await list.close()
  }
  // or Chromium switches the extension off when it starts again, since it is not from its store
  await change('await developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })')
  return {
    documents,
    find: async (url) => {
      await expect.poll(() => context.pages().some((page) => page.url().startsWith(url))).toBe(true)
      const page = context.pages().findLast((page) => page.url().startsWith(url))!
      return {
        evaluate: (expression) => page.evaluate(`(async () => ${expression})()`),
        // again when it was cut off by a form on its way
        go: (url) => expect(() => page.goto(url)).toPass(),
        press: (x, y) => page.mouse.click(x, y),
        type: async (text) => {
          for (const key of text) await page.keyboard.press(key === ENTER ? 'Enter' : key)
        },
      }
    },
    openOwn: () => expect(() => page('tab.html')).toPass({ timeout: 5000 }),
    sleep: () => session.send('ServiceWorker.stopAllWorkers'),
    pin: () => change('const [{ id: extensionId }] = await developerPrivate.getExtensionsInfo(); await developerPrivate.updateExtensionConfiguration({ extensionId, pinnedToToolbar: true })'),
    // Playwright does not know the popup as a page
    shoot: async () => {
      const { targetInfos } = await session.send('Target.getTargets')
      const { targetId } = targetInfos.find(({ url }) => url.endsWith('/popup.html'))!
      const { sessionId } = await session.send('Target.attachToTarget', { targetId })
      const answer = new Promise<string>((done) => session.on('Target.receivedMessageFromTarget', ({ message }) => done(JSON.parse(message).result.data)))
      await session.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: 1, method: 'Page.captureScreenshot' }) })
      return answer
    },
    close,
  }
}

const OWN = 'moz-extension://'
const EXTENSION = 'WebExtensionPolicy.getByID("vault@fkn.app")'
const firefox = async ({ prefs, isAllowed }: Options): Promise<Browser> => {
  const build = 'build/life-firefox'
  const { send, documents, close } = await openFirefox({
    build,
    prefs: { 'network.dns.forceResolve': '127.0.0.1', 'extensions.webextOptionalPermissionPrompts': !isAllowed, ...prefs },
  })
  const evaluateIn = async (context: string, expression: string) => {
    const { result, exceptionDetails } = await send('script.evaluate', { target: { context }, awaitPromise: true, expression: `(async () => JSON.stringify(await (${expression})))()` })
    if (exceptionDetails) throw Error(exceptionDetails.text)
    return JSON.parse(result.value ?? 'null')
  }
  const inWindow = async (expression: string) => evaluateIn((await send('browsingContext.getTree', { 'moz:scope': 'chrome' })).contexts[0].context, expression)
  // the driver starts an extension twice in a row to allow private windows. Installed by a person, who allows them there, it starts once
  await send('webExtension.uninstall', { extension: 'vault@fkn.app' })
  await inWindow(`ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs')
    .ExtensionPermissions.add('vault@fkn.app', { permissions: ['internal:privateBrowsingAllowed'], origins: [] })`)
  await send('webExtension.install', { extensionData: { type: 'path', path: resolve(build) } })

  type Context = { context: string, url: string }
  const search = async (url: string) => {
    const found = ((await send('browsingContext.getTree')).contexts as Context[]).findLast((tab) => tab.url.startsWith(url))
    // a tab of the start before can still be there, and nothing works in it
    const isAlive = found && (url !== OWN || (await evaluateIn(found.context, 'chrome.runtime.getPlatformInfo().then(() => true)').catch(() => false)))
    return isAlive ? found.context : undefined
  }
  return {
    documents,
    find: async (url) => {
      await expect.poll(() => search(url)).toBeTruthy()
      const context = (await search(url))!
      const act = (type: string, actions: object[]) => send('input.performActions', { context, actions: [{ type, id: type, actions }] })
      return {
        evaluate: (expression) => evaluateIn(context, expression),
        go: (url) => send('browsingContext.navigate', { context, url, wait: 'complete' }),
        press: (x, y) => act('pointer', [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }]),
        type: (text) => act('key', [...text].flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }])),
      }
    },
    openOwn: async () => {
      await expect.poll(() => inWindow(`!!${EXTENSION}?.active`)).toBe(true)
      await inWindow(`void (gBrowser.selectedTab = gBrowser.addTrustedTab(${EXTENSION}.getURL('tab.html')))`)
    },
    sleep: () => inWindow(`${EXTENSION}.extension.terminateBackground()`),
    isUpdateLate: () => inWindow(`ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs').AddonManagerPrivate.hasUpgradeListener('vault@fkn.app')`),
    inPopup: async (expression) => {
      const { value, error } = await inWindow(`new Promise((done) => {
        const { messageManager } = Services.wm.getMostRecentWindow('navigator:browser').document.querySelector('browser[webextension-view-type=popup]')
        const name = 'vault ' + Math.random()
        setTimeout(done, 2000, { error: 'the popup closed' })
        messageManager.addMessageListener(name, ({ data }) => done(data))
        messageManager.loadFrameScript('data:,' + encodeURIComponent('((view) => { try { sendAsyncMessage("' + name + '", { value: ' + ${JSON.stringify(expression)} + ' }) } catch (error) { sendAsyncMessage("' + name + '", { error: String(error) }) } })(content)'), false)
      })`)
      if (error) throw Error(error)
      return value
    },
    shoot: () =>
      inWindow(`(async () => {
        const { browsingContext, clientWidth, clientHeight } = document.querySelector('browser[webextension-view-type=popup]')
        const picture = await browsingContext.currentWindowGlobal.drawSnapshot(new DOMRect(0, 0, clientWidth, clientHeight), 1, 'white')
        const canvas = new OffscreenCanvas(picture.width, picture.height)
        canvas.getContext('2d').drawImage(picture, 0, 0)
        return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer()).toBase64()
      })()`),
    close,
  }
}

const STYLE = '<style>body { margin: 24px; font: 15px system-ui } input { display: block; box-sizing: border-box; width: 260px; height: 38px; margin: 10px 0; padding: 0 12px }</style>'

/** Answers `/any/path?<html>` with that html, under every name, on http and on https. */
const serve = async () => {
  const answer = ({ url = '' }: IncomingMessage, response: ServerResponse) => {
    const { pathname, search } = new URL(url, 'http://shop.example')
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(`<!doctype html><title>Shop</title>${STYLE}${pathname === '/in' ? '<h1>Welcome</h1>' : decodeURIComponent(search.slice(1))}`)
  }
  const pem = execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=shop.example', '-keyout', '-', '-out', '-'], { stdio: ['ignore', 'pipe', 'ignore'] })
  const servers = { http: createServer(answer), https: createSecureServer({ key: pem, cert: pem }, answer) }
  for (const server of Object.values(servers)) await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return {
    originOf: (host: string, scheme: keyof typeof servers = 'https') => `${scheme}://${host}:${(servers[scheme].address() as AddressInfo).port}`,
    stop: () => {
      for (const server of Object.values(servers)) {
        server.closeAllConnections()
        server.close()
      }
    },
  }
}

/** What a person does on a screen of the extension, whose window is `view`. */
const HANDS = `({
  text: () => view.document.body.innerText,
  find: (name) => {
    const found = [...view.document.querySelectorAll('button, a')].find((one) => one.innerText.trim().split('\\n')[0] === name || one.ariaLabel === name)
    if (!found) throw Error('no button ' + name + ' in: ' + view.document.body.innerText)
    return found
  },
  type: (label, text) => {
    const field = [...view.document.querySelectorAll('input, textarea')].find((one) => one.ariaLabel === label || one.labels[0]?.innerText === label)
    if (!field) throw Error('no field ' + label + ' in: ' + view.document.body.innerText)
    field.value = text
    field.dispatchEvent(new view.Event('input', { bubbles: true }))
  },
  send: () => view.document.activeElement.form.requestSubmit(),
})`
const MIDDLE = '(({ x, y, width, height }) => [x + width / 2, y + height / 2])'

export const start = async (name: 'chrome' | 'firefox', options: Options = {}) => {
  const { originOf, stop } = await serve()
  const browser = await { chrome: chromium, firefox }[name](options)
  const close = async () => {
    await browser.close()
    stop()
  }
  const findOwn = () => browser.find(name === 'chrome' ? 'chrome-extension://' : OWN)
  // the tab that opens by itself after installing
  let own = await findOwn().catch(async (error) => {
    await close()
    throw error
  })
  const inside: Evaluate = (expression) => own.evaluate(expression)

  const inPopup: Evaluate = browser.inPopup ?? ((expression) => inside(`((view) => ${expression})(chrome.extension.getViews({ type: 'popup' })[0])`))

  const screen = (evaluate: Evaluate) => {
    const act = (expression: string) => evaluate(`${HANDS}.${expression}`)
    return {
      text: (): Promise<string> => act('text()').catch(() => ''),
      press: (button: string) => act(`find(${JSON.stringify(button)}).click()`),
      type: (label: string, text: string) => act(`type(${JSON.stringify(label)}, ${JSON.stringify(text)})`),
      send: () => act('send()'),
    }
  }

  return {
    ...browser,
    originOf,
    inside,
    own: {
      ...screen((expression) => inside(`((view) => ${expression})(window)`)),
      /** With the mouse, since Firefox asks the person something only after a real press. */
      press: async (button: string) => {
        const [x, y] = await inside(`${MIDDLE}(((view) => ${HANDS})(window).find(${JSON.stringify(button)}).getBoundingClientRect())`)
        await own.press(x, y)
      },
    },
    /** The extension starts again, as it does for an update. Its tabs are gone then, so it opens another one. */
    restart: async () => {
      await inside('chrome.runtime.reload()').catch(() => {})
      await browser.openOwn()
      own = await findOwn()
    },
    popup: {
      ...screen(inPopup),
      evaluate: inPopup,
      isOpen: (): Promise<boolean> => inPopup('!!view').catch(() => false),
      /** As the button in the toolbar opens it. */
      open: () => inside('chrome.action.openPopup()'),
      close: () => inPopup('void view.setTimeout(() => view.close())').catch(() => {}),
    },
    /** Asks the background as the screens do. */
    ask: (call: string, ...given: unknown[]) => inside(`chrome.runtime.sendMessage(${JSON.stringify({ call, given })})`),
    /** Opens a web page in a new tab in front. */
    visit: async (html: string, { host = 'shop.example', scheme = 'https' as 'http' | 'https', isPrivate = false } = {}) => {
      const address = (html: string) => new URL(`${originOf(host, scheme)}/${crypto.randomUUID()}?${encodeURIComponent(html)}`).href
      const url = address(html)
      const open = isPrivate ? 'chrome.windows.create({ incognito: true, url }).then(({ tabs }) => tabs[0])' : 'chrome.tabs.create({ url })'
      const { id, windowId } = await inside(`((url) => ${open})(${JSON.stringify(url)})`)
      const tab = await browser.find(url)
      await expect.poll(() => tab.evaluate('document.readyState').catch(() => '')).toBe('complete')
      const press = async (selector: string) => {
        const [x, y] = await tab.evaluate(`${MIDDLE}(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`)
        await tab.press(x, y)
      }
      return {
        ...tab,
        id: id as number,
        show: () => inside(`Promise.all([chrome.windows.update(${windowId}, { focused: true }), chrome.tabs.update(${id}, { active: true })]).then(() => {})`),
        /** Another page on the same website. */
        address,
        press,
        fill: async (texts: Record<string, string>) => {
          for (const [selector, text] of Object.entries(texts)) {
            await press(selector)
            await tab.type(text)
          }
        },
        values: (): Promise<string[]> => tab.evaluate(VALUES),
        text: (): Promise<string> => tab.evaluate('document.body.innerText').catch(() => ''),
        badge: (): Promise<string> => inside(`chrome.action.getBadgeText({ tabId: ${id} })`),
        /** Presses the icon in the field that has the keyboard. */
        pressIcon: async () => {
          const found = `(() => {
            const { right, top, height } = document.activeElement.getBoundingClientRect()
            const icon = document.querySelector('vault-icon')
            const x = Array.from({ length: 60 }, (_, at) => right - at).find((x) => icon && document.elementFromPoint(x, top + height / 2) === icon)
            return x && [x - 8, top + height / 2]
          })()`
          await expect.poll(() => tab.evaluate(found)).toBeTruthy()
          const [x, y] = await tab.evaluate(found)
          await tab.press(x, y)
        },
      }
    },
    close,
  }
}
export type Rig = Awaited<ReturnType<typeof start>>

/** The same tests in both browsers, each with a fresh one, where the extension was just installed. */
export const inBoth = (tests: (rig: () => Rig, name: 'chrome' | 'firefox') => void, options?: Options) => {
  for (const name of ['chrome', 'firefox'] as const) {
    test.describe(name, () => {
      test.describe.configure({ timeout: 90_000 })
      let rig: Rig | undefined
      test.beforeEach(async () => { rig = await start(name, options) })
      test.afterEach(async () => {
        await rig?.close()
        rig = undefined
      })
      tests(() => rig!, name)
    })
  }
}
