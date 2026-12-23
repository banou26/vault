import { expect, test } from 'vitest'

import { compare } from '../../src/extension/offer'
import type { Fields } from '../../src/vault/items'

const site = 'https://shop.example'
const at = (address: string): Fields => ({ [`site ${address}`]: true })
const login = (id: string, fields: Fields, address = site) => ({ id, deleted: false, fields: { ...at(address), ...fields } })
const domainOf = (address: string) => new URL(address).hostname.split('.').slice(-2).join('.')
const ask = (typed: object, ...logins: Parameters<typeof compare>[1]) =>
  compare({ id: 'new', site, ...typed }, logins, (one, other) => domainOf(one) === domainOf(other))

const isNew = (fields: object) => ({ id: 'new', fields: { name: 'shop.example', ...at(site), ...fields } })
/** Nothing but the password, so that no login is filled where it was not before. */
const isUpdate = (id: string, password: string) => ({ id, fields: { password } })

test('what the vault does not have is a new login', () => {
  const ada = { username: 'ada', password: 'secret' }
  expect(ask(ada)).toEqual(isNew(ada))
  expect(ask({ password: 'secret' })).toEqual(isNew({ password: 'secret' }))
  expect(ask({ username: 'ada', newPassword: 'secret' })).toEqual(isNew(ada))
  expect(ask(ada, login('one', { username: 'eve', password: 'secret' })), 'two people with one password').toEqual(isNew(ada))
  expect(ask(ada, { ...login('one', ada), deleted: true }), 'a deleted one').toEqual(isNew(ada))
  expect(ask(ada, login('one', ada, 'https://bank.example')), 'another website').toEqual(isNew(ada))
  expect(ask({ newPassword: 'secret' }, login('one', { password: 'a' }), login('two', { password: 'b' })), 'nobody knows which').toEqual(isNew({ password: 'secret' }))
})

test('another password belongs to the login that was meant', () => {
  const [ada, eve] = [login('ada', { username: 'Ada', password: 'first' }), login('eve', { username: 'eve', password: 'other' })]
  expect(ask({ username: ' ada', password: 'second' }, eve, ada), 'by its username').toEqual(isUpdate('ada', 'second'))
  expect(ask({ password: 'first', newPassword: 'second' }, eve, ada), 'by the password before').toEqual(isUpdate('ada', 'second'))
  expect(ask({ newPassword: 'second' }, ada), 'the only one there').toEqual(isUpdate('ada', 'second'))
  const imported = login('imported', { username: 'ada', password: 'first' }, 'https://shop.example/account/login?from=home')
  expect(ask({ username: 'ada', password: 'second' }, imported), 'an address with a path').toEqual(isUpdate('imported', 'second'))
  const near = login('near', { username: 'ada', password: 'first' }, 'https://login.shop.example')
  expect(ask({ username: 'ada', password: 'second' }, near, ada), 'this very address first').toEqual(isUpdate('ada', 'second'))
  expect(ask({ username: 'ada', password: 'first', newPassword: 'second' }, near), 'the password before, at another address').toEqual(isUpdate('near', 'second'))
})

test('what may be for something else is a login of its own, and takes no password away', () => {
  const ada = { username: 'ada', password: 'first' }
  const second = { username: 'ada', password: 'second' }
  expect(ask(second, login('one', ada, 'https://mail.shop.example')), 'another service with the same username').toEqual(isNew(second))
  expect(ask(second, login('one', ada, 'https://shop.example:8006')), 'another program on the same computer').toEqual(isNew(second))
  expect(ask({ password: '1234' }, login('one', ada)), 'the PIN that a bank asks for next').toEqual(isNew({ password: '1234' }))
  const http = compare({ id: 'new', site: 'http://shop.example', ...second }, [login('one', ada)], (one, other) => domainOf(one) === domainOf(other))
  expect(http, 'on http, where a login for https is never filled').toEqual({ id: 'new', fields: { name: 'shop.example', ...at('http://shop.example'), ...second } })
})

test('nothing is said about what the vault has', () => {
  expect(ask({ username: 'ADA', password: 'secret' }, login('one', { username: 'ada', password: 'secret' }))).toBeUndefined()
  expect(ask({ password: 'secret' }, login('one', { username: 'ada', password: 'secret' }), login('two', { username: 'eve', password: 'b' }))).toBeUndefined()
  expect(ask({ username: 'ada', password: 'secret' }, login('one', { password: 'secret' })), 'saved without a username').toBeUndefined()
  expect(ask({ username: 'ada', password: 'secret' }, login('one', { username: 'ada', password: 'secret' }, 'https://login.shop.example'))).toBeUndefined()
  expect(ask({ password: 'first', newPassword: 'second' }, login('one', { username: 'ada', password: 'second' })), 'saved before it was sent').toBeUndefined()
})
