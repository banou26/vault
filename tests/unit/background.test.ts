import '../weak'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { type Reach, Unreached } from '../../src/vault/vault'
import { account, computer } from '../fakes'

// What a browser test cannot do: a computer that sleeps or locks, and a quarter of an hour

const fkn = { asked: 0, isReached: true }
const parts = vi.hoisted(() => ({}) as { disk: ReturnType<typeof computer>, reach: Reach })
vi.mock('../../src/vault/disk', () => ({ get store() { return parts.disk.store }, get alone() { return parts.disk.alone } }))
vi.mock('../../src/extension/fkn', () => ({ get reach() { return parts.reach }, signIn: async () => {} }))

type Listener = (...given: unknown[]) => unknown
const startBrowser = () => {
  const heard: Record<string, Listener> = {}
  const on = (name: string) => ({ addListener: (listener: Listener) => void (heard[name] = listener) })
  const area = () => {
    const kept: Record<string, unknown> = {}
    return {
      kept,
      get: async (name?: string) => (name === undefined ? { ...kept } : name in kept ? { [name]: kept[name] } : {}),
      set: async (values: object) => void Object.assign(kept, values),
      remove: async (names: string | string[]) => { for (const name of [names].flat()) delete kept[name] },
      clear: async () => { for (const name in kept) delete kept[name] },
    }
  }
  const storage = { session: area(), local: area() }
  const alarms = new Map<string, { scheduledTime: number }>()
  vi.stubGlobal('location', { origin: 'chrome-extension://vault' })
  vi.stubGlobal('chrome', {
    storage,
    runtime: { sendMessage: async () => {}, onMessage: on('message'), onInstalled: on('installed'), onUpdateAvailable: on('update') },
    alarms: {
      get: async (name: string) => alarms.get(name),
      create: async (name: string, { delayInMinutes = 0, periodInMinutes = 0 }) => void alarms.set(name, { scheduledTime: Date.now() + (delayInMinutes + periodInMinutes) * 60_000 }),
      clear: async (name: string) => alarms.delete(name),
      onAlarm: on('alarm'),
    },
    idle: { onStateChanged: on('idle') },
    action: { setBadgeBackgroundColor: async () => {}, setBadgeText: async () => {} },
    tabs: { get: async () => ({ active: false }) },
  })
  const ask = (call: string, ...given: unknown[]) => heard.message!({ call, given }, { origin: 'chrome-extension://vault' }) as Promise<{ value: { open: boolean } }>
  return { heard, storage, alarms, ask, isOpen: async () => (await ask('status')).value.open }
}

const startBackground = () => {
  vi.resetModules()
  return import('../../src/extension/background')
}

let browser: ReturnType<typeof startBrowser>
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const mine = account()
  Object.assign(fkn, { asked: 0, isReached: true })
  parts.disk = computer()
  parts.reach = async (work) => {
    fkn.asked += 1
    if (!fkn.isReached) throw new Unreached('silent')
    return work({ ...mine.fkn, name: async () => 'Ben' })
  }
  browser = startBrowser()
  await startBackground()
  await browser.ask('create', 'correct horse battery staple')
})
afterEach(() => vi.useRealTimers())

const pass = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000)

test('stopped and started again it is as open as before, and whoever asks first waits for that', async () => {
  const { ask } = browser
  await ask('set', 'one', { password: 'secret' })
  await startBackground()
  expect(await ask('list')).toMatchObject({ value: [{ id: 'one', fields: { password: 'secret' } }] })
})

test('a computer that slept past the picked time finds it locked, though no alarm came', async () => {
  const { storage, ask, isOpen } = browser
  storage.local.kept.lockAfter = 15
  await ask('use')
  pass(14)
  expect(await isOpen()).toBe(true)
  await ask('use')
  pass(14)
  expect(await isOpen(), 'used in between').toBe(true)
  expect(storage.session.kept).toHaveProperty('key')
  pass(2)
  expect(await ask('list')).toEqual({ refused: 'password' })
  expect(storage.session.kept).toEqual({})
})

test('it locks with the computer, but only where a time is picked', async () => {
  const { heard, storage, isOpen } = browser
  await heard.idle!('locked')
  expect(await isOpen()).toBe(true)
  storage.local.kept.lockAfter = 15
  await heard.idle!('idle')
  expect(await isOpen()).toBe(true)
  await heard.idle!('locked')
  expect([await isOpen(), storage.session.kept]).toEqual([false, {}])
})

test('what is typed waits for five minutes, and only with an address to save it for', async () => {
  const { heard, storage, alarms } = browser
  const type = (origin: string, id: number) => heard.message!({ typed: { username: 'ada', password: 'secret' } }, { origin, tab: { id } })
  for (const [at, origin] of ['null', 'moz-nullprincipal:{0}', 'https://shop.example'].entries()) expect(type(origin, at)).toBeUndefined()
  await expect.poll(() => storage.session.kept).toMatchObject({ 'typed 2': { username: 'ada', password: 'secret', site: 'https://shop.example' } })
  expect(Object.keys(storage.session.kept)).toEqual(['key', 'typed 2'])
  expect(Math.round((alarms.get('typed 2')!.scheduledTime - Date.now()) / 60_000)).toBe(5)
  await heard.alarm!({ name: 'typed 2' })
  expect(Object.keys(storage.session.kept)).toEqual(['key'])
})

test('nothing that is typed waits for a vault that nobody made', async () => {
  const { heard, storage, ask } = browser
  await ask('forget')
  heard.message!({ typed: { username: 'ada', password: 'secret' } }, { origin: 'https://shop.example', tab: { id: 7 } })
  await new Promise((done) => setTimeout(done, 100))
  expect(Object.keys(storage.session.kept)).toEqual([])
})

test('a vault that is taken off this device leaves nothing in memory', async () => {
  const { storage, ask } = browser
  Object.assign(storage.session.kept, { draft: { id: 'one' }, 'typed 7': { password: 'secret' } })
  await ask('forget')
  expect(await ask('status')).toMatchObject({ value: { vault: false, open: false } })
  expect(Object.keys(storage.session.kept)).toEqual([])
})

test('every quarter of an hour it sends what waits, and asks FKN for nothing else', async () => {
  const { heard, alarms, ask } = browser
  expect(alarms.get('sync')).toEqual({ scheduledTime: Date.now() + 15 * 60_000 })
  const isUnsent = async () => ((await ask('status')).value as unknown as { unsent: boolean }).unsent
  await ask('set', 'one', { password: 'secret' })
  await heard.alarm!({ name: 'sync' })
  expect(fkn.asked, 'it is only on this device').toBe(0)
  await ask('sync')
  await ask('replace', null)
  fkn.asked = 0
  await heard.alarm!({ name: 'sync' })
  expect([fkn.asked, await isUnsent()]).toEqual([0, false])
  fkn.isReached = false
  await ask('set', 'one', { password: 'another' })
  await vi.waitFor(() => expect(fkn.asked).toBe(1))
  expect(await isUnsent()).toBe(true)
  fkn.isReached = true
  await heard.alarm!({ name: 'sync' })
  expect([fkn.asked, await isUnsent()]).toEqual([2, false])
})
