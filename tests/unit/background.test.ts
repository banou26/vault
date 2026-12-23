import '../weak'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { Seen } from '../../src/extension/page/tab'
import { type Reach, Unreached } from '../../src/vault/vault'
import { account, computer } from '../fakes'

// What a browser test cannot do: a computer that sleeps or locks, and a quarter of an hour

const fkn = { asked: 0, isReached: true }
const parts = vi.hoisted(() => ({}) as { disk: ReturnType<typeof computer>, reach: Reach, seen: Omit<Seen, 'tabId'>[], isTyping: boolean })
vi.mock('../../src/vault/disk', () => ({ get store() { return parts.disk.store }, get alone() { return parts.disk.alone } }))
vi.mock('../../src/extension/fkn', () => ({ get reach() { return parts.reach }, signIn: async () => {} }))
vi.mock('../../src/extension/page/tab', () => ({ look: async () => parts.seen, isTyping: async () => parts.isTyping }))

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
  const windows = [{ id: 1 }, { id: 2 }]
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
    windows: { getAll: async () => windows, onRemoved: on('window') },
    publicSuffix: { getDomain: (host: string) => host.split('.').slice(-2).join('.') },
  })
  const ask = (call: string, ...given: unknown[]) => heard.message!({ call, given }, { origin: 'chrome-extension://vault' }) as Promise<{ value: { open: boolean } }>
  /** What a document of tab 7 says that somebody typed. */
  const type = (typed: object, origin = 'https://shop.example', incognito = false) => heard.message!({ typed }, { origin, tab: { id: 7, incognito }, documentId: 'first' })
  return { heard, storage, alarms, windows, ask, type, waits: () => storage.session.kept['typed 7'], isOpen: async () => (await ask('status')).value.open }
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
  parts.seen = []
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

test('it locks with the last window, though the browser goes on without one', async () => {
  const { heard, storage, windows, isOpen } = browser
  windows.pop()
  await heard.window!(2)
  expect(await isOpen()).toBe(true)
  windows.pop()
  await heard.window!(1)
  expect([await isOpen(), storage.session.kept]).toEqual([false, {}])
})

test('a tab that is older than the extension gets its script, and our own website never does', async () => {
  const got: unknown[] = []
  Object.assign(chrome.tabs, { query: async () => ['https://shop.example/', 'https://vault.fkn.app/', 'http://bank.example/'].map((url, id) => ({ id, url })) })
  Object.assign(chrome, { scripting: { executeScript: async (given: unknown) => void got.push(given) } })
  await browser.heard.installed!({ reason: 'update' })
  expect(got).toEqual([0, 2].map((tabId) => ({ target: { tabId, allFrames: true }, files: ['page.js'] })))
})

const SIGN_IN = { username: 'ada', password: 'secret' }

test('what is typed waits for five minutes, only with an address to save it for, and never out of a private window', async () => {
  const { heard, storage, alarms, type, waits } = browser
  for (const origin of ['null', 'moz-nullprincipal:{0}']) expect(type(SIGN_IN, origin)).toBeUndefined()
  type(SIGN_IN, undefined, true)
  await new Promise((done) => setTimeout(done, 100))
  expect(waits()).toBeUndefined()
  expect(type(SIGN_IN)).toBeUndefined()
  await expect.poll(waits).toMatchObject({ ...SIGN_IN, site: 'https://shop.example' })
  expect(Math.round((alarms.get('typed 7')!.scheduledTime - Date.now()) / 60_000)).toBe(5)
  await heard.alarm!({ name: 'typed 7' })
  expect(Object.keys(storage.session.kept)).toEqual(['key'])
})

test('a username that comes alone is for the password after it, and takes the place of none', async () => {
  const { type, waits } = browser
  type(SIGN_IN)
  await expect.poll(waits).toMatchObject(SIGN_IN)
  type({ username: 'old@bank.example' })
  await expect.poll(waits, { message: 'a new account can ask for one more address' }).toMatchObject({ ...SIGN_IN, alone: 'old@bank.example' })
  type({ username: 'eve' })
  type({ password: 'another' })
  await expect.poll(waits).toMatchObject({ username: 'eve', password: 'another' })

  type({ username: 'eve' })
  type({ password: 'third' }, 'https://bank.example')
  await expect.poll(waits, { message: 'another website never gets it' }).toMatchObject({ password: 'third', site: 'https://bank.example' })
  expect(waits()).not.toHaveProperty('username', 'eve')
})

test('whoever types the same username once more, alone, was not let in', async () => {
  const { type, waits } = browser
  const badges: string[] = []
  Object.assign(chrome.action, { setBadgeText: async ({ text }: { text: string }) => void badges.push(text) })
  type(SIGN_IN)
  await expect.poll(waits).toMatchObject(SIGN_IN)
  await expect.poll(() => badges).not.toEqual([])
  type({ username: 'Ada' })
  await expect.poll(waits).toMatchObject({ alone: 'Ada' })
  expect(waits()).not.toHaveProperty('password')
  await expect.poll(() => badges.at(-1), { timeout: 3000 }).toBe('')

  type({ username: 'ada', newPassword: 'new' })
  await expect.poll(waits).toMatchObject({ newPassword: 'new' })
  type({ username: 'ada' })
  await expect.poll(waits, { message: 'the page after a new account can ask for a sign-in' }).toMatchObject({ newPassword: 'new', alone: 'ada' })
})

test('a password that the website did not take is not offered, but a new one always is', async () => {
  const { ask, type, waits } = browser
  const kinds = ['username', 'password'] satisfies Seen['kinds']
  const show = (documentId: string, origin = 'https://shop.example') => { parts.seen = [{ documentId, origin, kinds }] }
  const offered = async (kinds: string[]) => ((await ask('offer', 7, kinds)).value as unknown as { fields: object } | undefined)?.fields
  const look = () => new Promise((done) => setTimeout(done, 200))
  show('first')
  type(SIGN_IN)
  await expect.poll(waits).toMatchObject(SIGN_IN)
  await look()
  for (const asks of [kinds, ['code'], ['username']]) expect(await offered(asks), 'the page still asks, and may not have an answer yet').toBeUndefined()
  expect(await offered([])).toMatchObject(SIGN_IN)

  show('second', 'https://bank.example')
  await new Promise((done) => setTimeout(done, 1200))
  expect(waits(), 'another website asks').toMatchObject(SIGN_IN)
  show('third', 'https://login.shop.example')
  await expect.poll(waits, { timeout: 3000 }).toBeUndefined()
  type({ password: 'secret', newPassword: 'another' })
  await expect.poll(waits).toBeDefined()
  await look()
  expect(await offered(kinds)).toMatchObject({ password: 'another' })
})

test('the offer opens by itself, but not while somebody types', async () => {
  let opened = 0
  Object.assign(chrome.tabs, { get: async () => ({ active: true, url: 'https://shop.example/' }) })
  Object.assign(chrome.windows, { get: async () => ({ type: 'normal' }) })
  Object.assign(chrome.action, { openPopup: async () => void (opened += 1) })
  parts.isTyping = true
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] })
  browser.type(SIGN_IN)
  await expect.poll(() => vi.getTimerCount()).toBe(1)
  await vi.advanceTimersByTimeAsync(5000)
  expect(opened).toBe(0)
  parts.isTyping = false
  await vi.advanceTimersByTimeAsync(2000)
  expect(opened).toBe(1)
})

test('what is typed goes with its tab, whichever call is the first to hear that it is gone', async () => {
  const { alarms, type, waits } = browser
  const isGone = () => Promise.reject(new Error('Invalid tab ID: 7'))
  const { tabs } = chrome
  for (const parts of [{ tabs: { get: isGone } }, { tabs, action: { setBadgeText: isGone } }]) {
    Object.assign(chrome, parts)
    alarms.delete('typed 7')
    type(SIGN_IN)
    await expect.poll(() => alarms.has('typed 7')).toBe(true)
    await expect.poll(waits).toBeUndefined()
  }
})

test('nothing that is typed waits for a vault that nobody made', async () => {
  const { storage, ask, type } = browser
  await ask('forget')
  type(SIGN_IN)
  await new Promise((done) => setTimeout(done, 100))
  expect(Object.keys(storage.session.kept)).toEqual([])
})

test('after the passkey it goes back to the page, then closes its tab, and opens the popup only when that opened the vault', async () => {
  const { ask } = browser
  let did: unknown[] = []
  let focused = true
  const note = (name: string, answer?: object) => async (...given: unknown[]) => (did.push([name, ...given]), answer)
  const update = async (id: number, change: object) => {
    if (id === 9) throw new Error('No tab with id: 9.')
    return note('tab', { id, windowId: 2 })(id, change)
  }
  Object.assign(chrome.tabs, { update, remove: note('close') })
  Object.assign(chrome.windows, { update: note('window'), get: async () => ({ type: 'normal', focused }) })
  Object.assign(chrome.action, { openPopup: note('popup') })
  const goBack = async (opened: boolean, { from = 7, active = true } = {}) => {
    did = []
    expect(await ask('goBack', { id: 5, windowId: 1, active }, from, opened)).toEqual({ value: undefined })
    return did
  }
  const [tab, page, close] = [['tab', 7, { active: true }], ['window', 2, { focused: true }], ['close', 5]]
  expect(await goBack(true)).toEqual([tab, page, close, ['popup', { windowId: 2 }]])
  expect(await goBack(true, { from: 9 }), 'the page is gone, and this may be the last tab of the browser').toEqual([])
  expect(await goBack(true, { active: false }), 'they went on to another tab').toEqual([close])
  expect(await goBack(false), 'they cancelled').toEqual([tab, page, close])
  focused = false
  expect(await goBack(false), 'it ended by itself while they were in another program').toEqual([tab, close])
  expect(await goBack(true), "the system's own window was in front").toEqual([tab, page, close, ['popup', { windowId: 2 }]])
})

test('an edit that is not finished is locked with the vault, and opens with it', async () => {
  const { storage, ask } = browser
  const draft = [{ id: 'one', after: { password: 'half typed' } }]
  const shows = () => JSON.stringify(storage.session.kept).includes('half typed')
  storage.session.kept.draft = draft
  await ask('lock')
  expect(shows()).toBe(false)
  await startBackground()
  expect(await ask('unlock', 'not this one')).toMatchObject({ refused: 'password' })
  expect(shows()).toBe(false)
  await ask('unlock', 'correct horse battery staple')
  expect(storage.session.kept.draft).toEqual(draft)

  storage.session.kept.draft = 'locked by nobody'
  await ask('lock')
  expect(await ask('unlock', 'correct horse battery staple'), 'the vault opens all the same').toEqual({ value: undefined })
})

test('a vault that is taken off this device leaves nothing of the person, and the choices stay', async () => {
  const { storage, ask } = browser
  Object.assign(storage.session.kept, { draft: { id: 'one' }, 'typed 7': { password: 'secret' } })
  Object.assign(storage.local.kept, { never: ['https://clinic.example'], lockAfter: 15 })
  await ask('forget')
  expect(await ask('status')).toMatchObject({ value: { vault: false, open: false } })
  expect(Object.keys(storage.session.kept)).toEqual([])
  expect(storage.local.kept).toEqual({ never: [], lockAfter: 15 })
})

test('every quarter of an hour it sends what waits, and asks FKN for nothing else', async () => {
  const { heard, alarms, ask } = browser
  expect(alarms.get('sync')).toEqual({ scheduledTime: Date.now() + 15 * 60_000 })
  const isUnsent = async () => ((await ask('status')).value as unknown as { unsent: boolean }).unsent
  await ask('set', 'one', { password: 'secret' })
  await heard.alarm!({ name: 'sync' })
  expect(fkn.asked, 'it is only on this device').toBe(0)
  await ask('sync')
  await ask('replace', null, 'Ben')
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
