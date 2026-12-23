// A locked file of Bitwarden, made with Node's own functions. How it is locked: libs/legacy-crypto of github.com/bitwarden/clients, and
// crates/bitwarden-crypto of github.com/bitwarden/sdk-internal.
import { argon2Sync, createCipheriv, createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto'

import { expect, test } from 'vitest'

import { Refused } from '../../src/vault/file'
import { readExport } from '../../src/vault/import'

const INSIDE = JSON.stringify({ encrypted: false, folders: [], items: [{ id: 'shop', type: 1, name: 'Shop', login: { username: 'me', password: 'pw' } }] })
const refused = (why: Refused['why']) => expect.objectContaining({ why })
const open = (file: object, password?: string) => readExport(new TextEncoder().encode(JSON.stringify(file)), password)

const lock = (password: string, kdf: { kdfType: 0 | 1, kdfIterations: number, kdfMemory?: number, kdfParallelism?: number }) => {
  const salt = randomBytes(16).toString('base64')
  const main = kdf.kdfType === 0
    ? pbkdf2Sync(password, salt, kdf.kdfIterations, 32, 'sha256')
    : argon2Sync('argon2id', {
      message: password,
      nonce: createHash('sha256').update(salt).digest(),
      passes: kdf.kdfIterations,
      memory: kdf.kdfMemory! * 1024,
      parallelism: kdf.kdfParallelism!,
      tagLength: 32,
    })
  const [aes, mac] = ['enc', 'mac'].map((part) => createHmac('sha256', main).update(part).update(Buffer.from([1])).digest()) as [Buffer, Buffer]
  const locked = (inside: string) => {
    const iv = randomBytes(16)
    const cipher = createCipheriv('aes-256-cbc', aes, iv)
    const data = Buffer.concat([cipher.update(inside), cipher.final()])
    return `2.${[iv, data, createHmac('sha256', mac).update(iv).update(data).digest()].map((part) => part.toString('base64')).join('|')}`
  }
  return { encrypted: true, passwordProtected: true, salt, ...kdf, encKeyValidation_DO_NOT_EDIT: locked('b2c3d4e5-0000-4000-8000-000000000000'), data: locked(INSIDE) }
}

test('it opens with its password only', async () => {
  for (const kdf of [{ kdfType: 0, kdfIterations: 5000 }, { kdfType: 1, kdfIterations: 2, kdfMemory: 16, kdfParallelism: 4 }] as const) {
    const file = lock('pass wörd', kdf)
    expect(await open(file, 'pass wörd')).toEqual({ shop: { name: 'Shop', username: 'me', password: 'pw' } })
    await expect(open(file)).rejects.toThrow(refused('password'))
    await expect(open(file, 'another')).rejects.toThrow(refused('password'))
    const changed = { ...file, data: file.data.replace(/^2\.(.)/, (_, letter) => (letter === 'A' ? '2.B' : '2.A')) }
    await expect(open(changed, 'pass wörd'), 'the password is right, and the file is not whole').rejects.toThrow(refused('damaged'))
  }
})

test('the page goes on while it opens', async () => {
  const file = lock('pass wörd', { kdfType: 1, kdfIterations: 3, kdfMemory: 64, kdfParallelism: 4 })
  const start = performance.now()
  let [last, longest] = [start, 0]
  const look = () => {
    const now = performance.now()
    longest = Math.max(longest, now - last)
    last = now
  }
  const timer = setInterval(look)
  await open(file, 'pass wörd')
  clearInterval(timer)
  look()
  expect(longest).toBeLessThan((last - start) / 2)
})
