import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { firefox } from '@playwright/test'

const id = '6f0f5f6e-6d0b-4c3b-9a55-2d6a4d0f7c11'

const always = {
  'extensions.webextensions.uuids': JSON.stringify({ 'vault@fkn.app': id }),
  'media.volume_scale': '0.0',
  'browser.shell.checkDefaultBrowser': false,
  'browser.aboutwelcome.enabled': false,
  'datareporting.policy.dataSubmissionEnabled': false,
}

/** The built extension in a fresh Firefox profile. Playwright cannot load one there, so this speaks WebDriver BiDi itself. */
export const openFirefox = async ({ build = 'build/firefox', prefs = {} } = {}) => {
  const profile = await mkdtemp(join(tmpdir(), 'vault-'))
  await writeFile(join(profile, 'user.js'), Object.entries({ ...always, ...prefs }).map(pref => `user_pref(${pref.map(part => JSON.stringify(part)).join(', ')});`).join('\n'))
  // from Firefox 153 on, only a session with system access can open a page of an extension
  const browser = spawn(process.env.FIREFOX || firefox.executablePath(), ['--headless', '--no-remote', '--remote-debugging-port=0', '--profile', profile], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } })
  const gone = new Promise<never>((_, reject) => browser.once('error', reject).once('exit', code => reject(Error(`Firefox stopped with ${code}`))))
  gone.catch(() => {})
  const address = await Promise.race([gone, new Promise<string>(done => {
    let said = ''
    browser.stderr.on('data', chunk => {
      const found = (said += chunk).match(/WebDriver BiDi listening on (ws:\S+)/)?.[1]
      if (found) done(found)
    })
  })])
  const socket = new WebSocket(`${address}/session`)
  await Promise.race([gone, new Promise(done => socket.addEventListener('open', done))])

  const waiting = new Map<number, PromiseWithResolvers<any>>()
  socket.addEventListener('message', ({ data }) => {
    const { id, type, result, error, message } = JSON.parse(data)
    if (type === 'error') waiting.get(id)?.reject(Error(`${error}: ${message}`))
    else waiting.get(id)?.resolve(result)
    waiting.delete(id)
  })
  let sent = 0
  const send = (method: string, params: object = {}) => {
    const answer = Promise.withResolvers<any>()
    waiting.set(sent += 1, answer)
    socket.send(JSON.stringify({ id: sent, method, params }))
    return Promise.race([gone, answer.promise])
  }

  await send('session.new', { capabilities: { alwaysMatch: { acceptInsecureCerts: true } } })
  await send('webExtension.install', { extensionData: { type: 'path', path: resolve(build) }, 'moz:allowPrivateBrowsing': true })
  const evaluate = async (context: string, expression: string) => {
    const { result, exceptionDetails } = await send('script.evaluate', { target: { context }, awaitPromise: true, expression: `(async () => JSON.stringify(await (${expression})))()` })
    if (exceptionDetails) throw Error(exceptionDetails.text)
    return JSON.parse(result.value ?? 'null')
  }
  const press = async (context: string, name: string) => {
    const [x, y] = await evaluate(context, `(() => {
      const button = [...document.querySelectorAll('button')].find((one) => (one.innerText.trim() || one.title) === ${JSON.stringify(name)})
      const { x, y, width, height } = button.getBoundingClientRect()
      return [Math.round(x + width / 2), Math.round(y + height / 2)]
    })()`)
    const actions = [{ type: 'pointerMove', x, y }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }]
    await send('input.performActions', { context, actions: [{ type: 'pointer', id: 'mouse', actions }] })
  }
  type Context = { context: string, url: string, children: Context[] }
  const all = (contexts: Context[]): Context[] => contexts.flatMap((one) => [one, ...all(one.children)])
  return {
    send,
    evaluate,
    page: async (name: string) => {
      const { context } = await send('browsingContext.create', { type: 'window' })
      await send('browsingContext.navigate', { context, url: new URL(name, `moz-extension://${id}/`).href, wait: 'complete' })
      return { evaluate: (expression: string) => evaluate(context, expression) }
    },
    /** Every document that is open, in tabs, windows and frames. `press` is a real press on the button with that name. */
    documents: async () =>
      all((await send('browsingContext.getTree')).contexts).map(({ context, url }) => ({
        url,
        evaluate: (expression: string): Promise<any> => evaluate(context, expression),
        press: (name: string) => press(context, name),
      })),
    close: async () => {
      const closed = new Promise(done => browser.once('exit', done))
      browser.kill()
      await closed
      await rm(profile, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}
