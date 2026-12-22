import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { firefox } from '@playwright/test'

const id = '6f0f5f6e-6d0b-4c3b-9a55-2d6a4d0f7c11'

const prefs = {
  'extensions.webextensions.uuids': JSON.stringify({ 'vault@fkn.app': id }),
  'media.volume_scale': '0.0',
  'browser.shell.checkDefaultBrowser': false,
  'browser.aboutwelcome.enabled': false,
  'datareporting.policy.dataSubmissionEnabled': false,
}

/** The built extension in a fresh Firefox profile. Playwright cannot load one there, so this speaks WebDriver BiDi itself. `proxy` is a port. */
export const openFirefox = async ({ build = 'build/firefox', proxy = 0, more = {} } = {}) => {
  const profile = await mkdtemp(join(tmpdir(), 'vault-'))
  const all = { ...prefs, ...(proxy && { 'network.proxy.type': 1, 'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': proxy }), ...more }
  await writeFile(join(profile, 'user.js'), Object.entries(all).map(pref => `user_pref(${pref.map(part => JSON.stringify(part)).join(', ')});`).join('\n'))
  const browser = spawn(process.env.FIREFOX || firefox.executablePath(), ['--headless', '--no-remote', '--remote-debugging-port=0', '--remote-allow-system-access', '--profile', profile], { stdio: ['ignore', 'ignore', 'pipe'] })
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
  return {
    send,
    page: async (name: string) => {
      const { context } = await send('browsingContext.create', { type: 'window' })
      await send('browsingContext.navigate', { context, url: `moz-extension://${id}/${name}`, wait: 'complete' })
      return {
        evaluate: async (expression: string) => {
          const { result, exceptionDetails } = await send('script.evaluate', { target: { context }, awaitPromise: true, expression: `(async () => JSON.stringify(await (${expression})))()` })
          if (exceptionDetails) throw Error(exceptionDetails.text)
          return JSON.parse(result.value ?? 'null')
        },
      }
    },
    close: async () => {
      const closed = new Promise(done => browser.once('exit', done))
      browser.kill()
      await closed
      await rm(profile, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}
