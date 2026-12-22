import { expect, test } from 'vitest'

import { groupOf } from '../../src/vault/site'

const owner = (address: string) => new URL(address).host.split(':')[0]!.split('.').slice(-2).join('.')
const page = (origin: string) => ({ origin, isNear: (address: string) => owner(address) === owner(origin) })

test('a login belongs on the host and port it was saved for', () => {
  for (const [site, origin, group] of [
    ['https://shop.example', 'https://shop.example', 'here'],
    ['https://shop.example/sign-in?from=mail', 'https://shop.example', 'here'],
    ['https://SHOP.example:443/', 'https://shop.example', 'here'],
    ['http://shop.example', 'https://shop.example', 'here'],
    ['https://www.shop.example', 'https://shop.example', 'near'],
    ['https://shop.example:8443', 'https://shop.example', 'near'],
    ['http://shop.example:8080', 'https://shop.example', 'near'],
    ['https://shop.example', 'https://shop.example.net', 'other'],
    ['https://bank.example', 'https://shop.example', 'other'],
    ['androidapp://shop.example', 'https://shop.example', 'near'],
  ] as const) expect(groupOf([site], page(origin)), `${site} on ${origin}`).toBe(group)
  expect(groupOf(['https://bank.example', 'https://shop.example'], page('https://shop.example')), 'any of its addresses counts').toBe('here')
  expect(groupOf(['no address'], { origin: 'https://shop.example', isNear: () => false })).toBe('other')
  expect(groupOf([], page('https://shop.example'))).toBe('other')
})

test('a page on http gets only what was saved there', () => {
  const shop = page('http://shop.example')
  expect(groupOf(['http://shop.example/sign-in'], shop)).toBe('here')
  expect(groupOf(['https://shop.example'], shop)).toBe('other')
  expect(groupOf(['http://www.shop.example'], shop)).toBe('other')
  expect(groupOf(['http://shop.example:8080'], shop)).toBe('other')
})
