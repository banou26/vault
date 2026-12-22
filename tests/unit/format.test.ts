// A second reader, written from docs/format.md with Node's own Argon2 and AES, opens the published example and what the app writes.
import { argon2Sync, createDecipheriv, createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { expect, test } from 'vitest'

import { type Bytes, changePassword, create, open, save, toHex } from '../../src/vault/file'
import { erase, set, shown } from '../../src/vault/items'

const file: Bytes = new Uint8Array(await readFile(new URL('../../docs/example.vault', import.meta.url)))
const example = JSON.parse(await readFile(new URL('../../docs/example.json', import.meta.url), 'utf8'))

const unlock = (key: Uint8Array, locked: Uint8Array, extra: Uint8Array) => {
  const cipher = createDecipheriv('aes-256-gcm', key, locked.subarray(0, 12)).setAAD(extra).setAuthTag(locked.subarray(-16))
  return Buffer.concat([cipher.update(locked.subarray(12, -16)), cipher.final()])
}

const read = (bytes: Uint8Array, main: string) => {
  const end = bytes.indexOf(10) + 1
  const line = bytes.subarray(0, end)
  const { format, vault, password } = JSON.parse(Buffer.from(line).toString())
  const [message, nonce] = [Buffer.from(main.normalize('NFKC')), Buffer.from(password.salt, 'hex')]
  const made = argon2Sync('argon2id', { message, nonce, parallelism: 1, tagLength: 32, memory: 65536, passes: 3 })
  const key = unlock(made, Buffer.from(password.locked, 'hex'), Buffer.alloc(0))
  expect(createHash('sha256').update(key).digest('hex').slice(0, 32)).toBe(vault)
  const text = unlock(key, bytes.subarray(end), line)
  expect(text.length % 4096).toBe(0)
  return { format, stamp: password.stamp, key: key.toString('hex'), body: JSON.parse(text.toString()) }
}

test('the published example says what is written beside it', async () => {
  const { password, ...inside } = example
  expect(read(file, password)).toEqual(inside)
  const { key, items } = await open(file, password)
  expect(toHex(key)).toBe(example.key)
  expect(Object.values(items).map((item) => shown(item).name)).toEqual(expect.arrayContaining(['Bank', 'Wi-Fi']))
})

test('one password from two keyboards opens the vault, and nothing is locked twice in the same way', async () => {
  const vault = await create(' Cafe\u0301 no. \uff11 ', 'a0a0a0a0')
  const files = [await save(vault), await save(vault)] as const
  expect((await open(files[0], ' Caf\u00e9 no. 1 ')).key).toEqual(vault.key)
  await expect(open(files[0], 'Caf\u00e9 no. 1')).rejects.toThrow('password')
  const [one, two] = files.map((bytes) => toHex(bytes.slice(bytes.indexOf(10) + 1)).slice(0, 24))
  expect(one).not.toBe(two)
  expect((await changePassword(vault, 'the same', 'a0a0a0a0')).header.password.salt).not.toBe(vault.header.password.salt)
})

test('what the app writes is in the published format', async () => {
  const empty = await create('first main password', 'a0a0a0a0')
  let items = set({}, { one: { name: 'Café', password: 'first' }, two: { name: 'Shop' } }, 'b1b1b1b1')
  items = erase(set(items, { one: { name: null, password: 'second' }, file: { name: 'Mail' } }, 'c2c2c2c2', 0), 'two')
  const vault = await changePassword({ ...empty, items }, 'Correct horse battery staple', 'd3d3d3d3')
  const [typed, later] = [[expect.any(Number), 'b1b1b1b1'], [expect.any(Number), 'c2c2c2c2']]
  expect(read(await save(vault), 'Correct horse battery staple')).toEqual({
    format: 1,
    stamp: [expect.any(Number), 'd3d3d3d3'],
    key: toHex(vault.key),
    body: { items: { file: { name: [[1, 'c2c2c2c2', 'Mail']] }, one: { name: [[...later, null], [...typed, 'Café']], password: [[...later, 'second'], [...typed, 'first']] }, two: { name: [typed] } } },
  })
})
