import { execFileSync } from 'node:child_process'

import { expect, test } from '@playwright/test'

import { openDevice } from '../browser/extension/device'
import { openNetwork } from '../browser/extension/network'

// On a copy of FKN that runs on this computer, never on the real one. FKN_LIB is the folder with the library that was built for it:
//   FKN_LIB=../fkn/lib npm run test:signed-in

const web = 'http://localhost:1234'
const main = 'correct horse battery staple'

type Device = Awaited<ReturnType<typeof openDevice>>
type Document = Awaited<ReturnType<Device['documents']>>[number]

/** What the background answers, and an error when it threw one. */
const get = async (device: Device, ...asked: [name: string, ...unknown[]]) => {
  const { value, error } = await device.ask(...asked)
  if (error) throw Error(error)
  return value
}

/** A page or frame of FKN, once it says something. */
const fkn = async (device: Device, path: string, words: string) => {
  let found: Document | undefined
  const said = async () => {
    found = (await device.documents()).find(({ url }) => url.startsWith(web + path))
    return found?.evaluate('document.body.innerText').catch(() => undefined)
  }
  await expect.poll(said, { message: `${path} says "${words}"` }).toContain(words)
  return found!
}

for (const name of ['chrome', 'firefox'] as const) {
  test(`two devices of one person keep one vault in ${name}`, async () => {
    execFileSync('npx', ['vp', 'build', '--config', 'tests/signed-in/build.ts', '--mode', name], { stdio: 'ignore' })
    const account = `vault-${name}-${Date.now()}`
    const enter = async (page: Document, button: string) => {
      const fields = { email: `${account}@rig.local`, password: 'vault-rig-Rk5vTq9WmZc3Hn7Y' }
      await page.evaluate(`document.querySelectorAll('[type=email], [type=password]').forEach((field) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(fields)}[field.type])
        field.dispatchEvent(new Event('input', { bubbles: true }))
      })`)
      await page.press(button)
    }
    /** Signs in where the extension asks for it, and comes back when its tab has closed by itself. */
    const signIn = async (device: Device, card: string, button: string) => {
      const signedIn = get(device, 'signIn')
      const { press } = await fkn(device, '/api', card)
      const window = async () => (await device.documents()).some(({ url }) => url.startsWith(`${web}/connect`))
      // FKN takes no press in the first moment of its card
      await expect(async () => {
        await press('Connect')
        await expect.poll(window, { timeout: 2_000 }).toBe(true)
      }).toPass()
      await enter(await fkn(device, '/connect', button), button)
      await signedIn
      expect(await device.open()).toEqual([])
    }

    const network = await openNetwork({ rig: true })
    const devices = [await openDevice(name, network, 'rig'), await openDevice(name, network, 'rig')] as const
    const [first, second] = devices
    const sync = async (...all: Device[]) => {
      for (const device of all) expect(await get(device, 'sync')).toMatchObject({ state: 'done' })
      expect([await first.open(), await second.open()]).toEqual([[], []])
    }
    try {
      // whoever is signed in at fkn.app is signed in at the vault's site as well
      await first.page(`${web}/register`)
      await enter(await fkn(first, '/register', 'Create account'), 'Create account')
      await fkn(first, '/', 'Verify your email')
      await get(first, 'create', main)
      expect(await get(first, 'sync')).toEqual({ state: 'empty', version: null, account })
      expect(await get(first, 'replace', null)).toMatchObject({ state: 'done' })

      expect(await get(second, 'sync')).toEqual({ state: 'signed out', version: null })
      await signIn(second, 'Connect your account', 'Sign in and connect')
      expect(await get(second, 'sync')).toMatchObject({ state: 'locked' })
      await get(second, 'unlockFrom', main)

      await get(first, 'set', 'shop', { name: 'shop.example', password: 'one' })
      await get(second, 'set', 'bank', { name: 'bank.example', password: 'two' })
      await sync(first, second, first)
      await Promise.all([get(first, 'set', 'shop', { password: 'three' }), get(second, 'set', 'shop', { note: 'four' })])
      await sync(first, second, first)
      const both = [
        { id: 'bank', deleted: false, fields: { name: 'bank.example', password: 'two' } },
        { id: 'shop', deleted: false, fields: { name: 'shop.example', password: 'three', note: 'four' } },
      ]
      expect([await get(first, 'list'), await get(second, 'list')]).toEqual([both, both])

      // FKN's own key is forgotten here. The text file runs none of FKN's code
      const text = await first.page(`${web}/licenses.txt`)
      await text.evaluate(`new Promise((done) => {
        const opened = indexedDB.open('fkn-e2e')
        opened.onsuccess = () => {
          const work = opened.result.transaction('remember', 'readwrite')
          work.objectStore('remember').clear()
          work.oncomplete = () => done(opened.result.close())
        }
      })`)
      expect(await get(first, 'sync')).toEqual({ state: 'shut', version: null })
      await signIn(first, 'Sign in again to open your encrypted files', 'Unlock with account password')
      await sync(first)
      expect(network.asked.filter((host) => host.includes('fkn'))).toEqual([])
    } finally {
      for (const { close } of devices) await close()
      network.close()
    }
  })
}
