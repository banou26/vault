import { expect, test } from 'vitest'

import { compare } from '../../src/extension/offer'
import type { Fields } from '../../src/vault/items'

const site = 'https://shop.example'
const here: Fields = { [`site ${site}`]: true }
const login = (id: string, fields: Fields, address = here) => ({ id, deleted: false, fields: { ...address, ...fields } })
const domainOf = (address: string) => new URL(address).hostname.split('.').slice(-2).join('.')
const ask = (typed: object, ...logins: Parameters<typeof compare>[1]) =>
  compare({ id: 'new', site, ...typed }, logins, (one, other) => domainOf(one) === domainOf(other))

const isNew = (fields: object) => ({ id: 'new', fields: { name: 'shop.example', ...here, ...fields } })
const isUpdate = (id: string, password: string) => ({ id, fields: { ...here, password } })

test('what the vault does not have is a new login', () => {
  const ada = { username: 'ada', password: 'secret' }
  expect(ask(ada)).toEqual(isNew(ada))
  expect(ask({ password: 'secret' })).toEqual(isNew({ password: 'secret' }))
  expect(ask({ username: 'ada', newPassword: 'secret' })).toEqual(isNew(ada))
  expect(ask(ada, login('one', { username: 'eve', password: 'secret' })), 'two people with one password').toEqual(isNew(ada))
  expect(ask(ada, { ...login('one', ada), deleted: true }), 'a deleted one').toEqual(isNew(ada))
  expect(ask(ada, login('one', ada, { 'site https://bank.example': true })), 'another website').toEqual(isNew(ada))
  expect(ask({ password: 'secret' }, login('one', { password: 'a' }), login('two', { password: 'b' })), 'nobody knows which').toEqual(isNew({ password: 'secret' }))
})

test('another password belongs to the login that was meant', () => {
  const [ada, eve] = [login('ada', { username: 'Ada', password: 'first' }), login('eve', { username: 'eve', password: 'other' })]
  expect(ask({ username: ' ada', password: 'second' }, eve, ada), 'by its username').toEqual(isUpdate('ada', 'second'))
  expect(ask({ password: 'first', newPassword: 'second' }, eve, ada), 'by the password before').toEqual(isUpdate('ada', 'second'))
  expect(ask({ newPassword: 'second' }, ada), 'the only one there').toEqual(isUpdate('ada', 'second'))
  const near = login('near', { username: 'ada', password: 'first' }, { 'site https://login.shop.example': true })
  expect(ask({ username: 'ada', password: 'second' }, near), 'saved for another address').toEqual(isUpdate('near', 'second'))
  expect(ask({ username: 'ada', password: 'second' }, near, ada), 'this very address first').toEqual(isUpdate('ada', 'second'))
})

test('nothing is said about what the vault has', () => {
  expect(ask({ username: 'ADA', password: 'secret' }, login('one', { username: 'ada', password: 'secret' }))).toBeUndefined()
  expect(ask({ password: 'secret' }, login('one', { username: 'ada', password: 'secret' }), login('two', { username: 'eve', password: 'b' }))).toBeUndefined()
  expect(ask({ username: 'ada', password: 'secret' }, login('one', { password: 'secret' })), 'saved without a username').toBeUndefined()
  expect(ask({ password: 'first', newPassword: 'second' }, login('one', { username: 'ada', password: 'second' })), 'saved before it was sent').toBeUndefined()
})
