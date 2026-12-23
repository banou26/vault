import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { beside } from '../../src/extension/beside'
import type { Seen } from '../../src/extension/page/tab'
import type { Fields } from '../../src/vault/items'

const parts = vi.hoisted(() => ({}) as { look: () => Promise<Seen[]>, offer: (...given: unknown[]) => Promise<unknown>, filled: unknown[] })
vi.mock('../../src/extension/host', () => ({ background: { offer: (...given: unknown[]) => parts.offer(...given) } }))
vi.mock('../../src/extension/page/tab', () => ({
  look: () => parts.look(),
  fill: async (...given: unknown[]) => {
    parts.filled.push(given)
    return ['password']
  },
}))

const documentAt = (origin: string, documentId = 'page'): Seen => ({ tabId: 7, documentId, origin, kinds: ['username', 'password'] })
const visit = (origin: string, ...seen: Seen[]) => {
  vi.stubGlobal('chrome', {
    tabs: { query: async () => [{ id: 7, url: `${origin}/login` }], get: async (id: number) => ({ id, url: `${origin}/small` }) },
    publicSuffix: { getDomain: (host: string) => host.split('.').slice(-2).join('.') },
  })
  parts.look = async () => seen
  return beside()
}

beforeEach(() => {
  parts.filled = []
  parts.offer = async () => undefined
  vi.stubGlobal('close', () => {})
  vi.stubGlobal('location', { search: '' })
})
afterEach(() => vi.useRealTimers())

test('a login goes only where it was saved for, whoever asks', async () => {
  const login = (...sites: string[]): Fields => ({ username: 'ada', password: 'secret', ...Object.fromEntries(sites.map((site) => [`site ${site}`, true])) })
  const page = (await visit('https://shop.example', documentAt('https://shop.example')))!
  expect(await page.fill(login('https://bank.example')), 'another website').toBe(false)
  expect(await page.fill(login()), 'none at all').toBe(false)
  const plain = (await visit('http://shop.example', documentAt('http://shop.example')))!
  expect(await plain.fill(login('https://shop.example')), 'on http').toBe(false)
  expect(parts.filled).toEqual([])

  expect(await page.fill(login('https://shop.example'), 'first')).toBe(true)
  expect(await plain.fill(login('http://shop.example'), 'first')).toBe(true)
  const values = { username: 'ada', password: 'secret', before: 'first', code: undefined }
  expect(parts.filled).toEqual(['https', 'http'].map((scheme) => [documentAt(`${scheme}://shop.example`), `${scheme}://shop.example`, values]))
})

test('a frame of another website is not looked at', async () => {
  const page = (await visit('https://shop.example', documentAt('https://bank.example', 'one'), documentAt('https://login.shop.example', 'two')))!
  expect(page).toMatchObject({ origin: 'https://login.shop.example', kinds: ['username', 'password'] })
  expect(await visit('https://shop.example', documentAt('https://bank.example', 'one'))).toMatchObject({ origin: 'https://shop.example', kinds: [] })
})

test('a page that never answers does not hold up the popup, and one of the browser has nothing to fill', async () => {
  vi.useFakeTimers()
  const late = visit('https://shop.example')
  parts.look = () => new Promise(() => {})
  await vi.advanceTimersByTimeAsync(1000)
  expect(await late).toMatchObject({ origin: 'https://shop.example', kinds: [] })
  expect(await visit('chrome://settings')).toBeUndefined()
})

test('the offer is for the tab and its fields, and one that does not come leaves the page as it is', async () => {
  const [offer, site] = [{ id: 'one', fields: { password: 'secret' } }, 'https://shop.example']
  parts.offer = async (tabId, kinds) => (tabId === 7 && Array.isArray(kinds) && kinds.includes('password') ? offer : undefined)
  expect(await visit(site, documentAt(site))).toMatchObject({ offer })
  parts.offer = () => Promise.reject(new Error('The message port closed before a response was received.'))
  expect(await visit(site, documentAt(site))).toMatchObject({ origin: site, kinds: ['username', 'password'], offer: undefined })
})

test('in a window of its own it goes by the address', async () => {
  vi.stubGlobal('location', { search: '?9' })
  const asked: unknown[] = []
  parts.offer = async (tabId) => void asked.push(tabId)
  expect(await visit('https://shop.example')).toMatchObject({ origin: 'https://shop.example' })
  expect(asked).toEqual([9])
})
