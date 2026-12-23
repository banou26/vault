// The locked file. docs/format.md describes it for other programs, so a change here is a change there.
import { argon2id } from '@noble/hashes/argon2.js'

import { compare, equal, type Items, merge, type Stamp } from './items'

export type Bytes = Uint8Array<ArrayBuffer>
/** `vault` is made from the vault's key, which never changes. A new main password locks that same key again. */
type Header = { format: number, vault: string, password: { stamp: Stamp, salt: string, locked: string } }
export type Vault = { header: Header, key: Bytes, items: Items }

/** Why a vault did not open: a wrong password or none yet, an account without a vault, another vault, a file by a newer version of the app, or one that is not whole. */
export class Refused extends Error {
  why: 'password' | 'empty' | 'other' | 'newer' | 'damaged'
  /** When the right main password was set. The day tells somebody which of their passwords it is. */
  since?: number
  constructor(why: Refused['why'], since?: number) {
    super(why)
    this.why = why
    this.since = since
  }
}
const refuse = (why: Refused['why']) => () => {
  throw new Refused(why)
}

const FORMAT = 1
const BLOCK = 4096
const NONCE = 12

export const encode = (text: string) => new TextEncoder().encode(text)
const decode = (bytes: Bytes) => new TextDecoder().decode(bytes)
export const random = (length: number) => crypto.getRandomValues(new Uint8Array(length))
export const join = (first: Bytes, second: Bytes) => {
  const all = new Uint8Array(first.length + second.length)
  all.set(first)
  all.set(second, first.length)
  return all
}

/** A random nonce, the text under AES-256-GCM, its tag. `beside` stays readable, but nothing opens once it was changed. */
const lock = async (key: Bytes, text: Bytes, beside: Bytes) => {
  const iv = random(NONCE)
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt'])
  return join(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: beside }, aes, text)))
}
const unlock = async (key: Bytes, locked: Bytes, beside: Bytes) => {
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt'])
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: locked.subarray(0, NONCE), additionalData: beside }, aes, locked.subarray(NONCE)))
}
const nothing = new Uint8Array()

/** The vault's key is locked in one way, whether the other key comes from the main password or from a passkey. So is what the extension locks under it. */
export const lockKey = (key: Bytes, by: Bytes) => lock(by, key, nothing)
export const unlockKey = (locked: Bytes, by: Bytes) => unlock(by, locked, nothing).catch(refuse('password'))

const stretch = (password: string, salt: Bytes) =>
  new Uint8Array(argon2id(encode(password.normalize('NFKC')), salt, { m: 64 * 1024, t: 3, p: 1, dkLen: 32 }))

export const nameOf = async (key: Bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', key), 0, 16).toHex()

const keyIn = async ({ password: { stamp, salt, locked } }: Header, password: string) => {
  const made = stretch(password, Uint8Array.fromHex(salt)) // throws where there are no 64 MiB, and that is not a wrong password
  return unlockKey(Uint8Array.fromHex(locked), made).catch(() => {
    throw new Refused('password', stamp[0])
  })
}
const headerFor = async (key: Bytes, password: string, stamp: Stamp): Promise<Header> => {
  const salt = random(16)
  const locked = await lockKey(key, stretch(password, salt))
  const header = { format: FORMAT, vault: await nameOf(key), password: { stamp, salt: salt.toHex(), locked: locked.toHex() } }
  await keyIn(header, password) // tried once, before it takes the place of the one that works
  return header
}

export const create = async (password: string, by: string): Promise<Vault> => {
  const key = random(32)
  return { header: await headerFor(key, password, [Date.now(), by]), key, items: {} }
}

export const changePassword = async (vault: Vault, password: string, by: string): Promise<Vault> => ({
  ...vault,
  header: await headerFor(vault.key, password, [Math.max(Date.now(), vault.header.password.stamp[0] + 1), by]),
})

/** The first line can be read without the password. */
export const read = (file: Bytes) => {
  const line = file.subarray(0, file.subarray(0, BLOCK).indexOf(10) + 1)
  let header: Header
  try {
    header = JSON.parse(decode(line))
  } catch {
    throw new Refused('damaged')
  }
  if (header?.format > FORMAT) throw new Refused('newer')
  const whole = /^[0-9a-f]{32} [0-9a-f]{32} [0-9a-f]{120}$/.test([header?.vault, header?.password?.salt, header?.password?.locked].join(' '))
  if (header?.format !== FORMAT || !whole) throw new Refused('damaged')
  return { header, line, body: file.subarray(line.length) }
}

/** With the main password, or with the key that an open vault has. */
export const open = async (file: Bytes, secret: string | Bytes): Promise<Vault> => {
  const { header, line, body } = read(file)
  const key = typeof secret === 'string' ? await keyIn(header, secret) : secret
  if ((await nameOf(key)) !== header.vault) throw new Refused('other')
  const text = await unlock(key, body, line).catch(refuse('damaged'))
  return { header, key, items: merge(JSON.parse(decode(text)).items, {}) } // in our own form, whichever program wrote it
}

/** Another file every time. It is opened again before anything is replaced by it. */
export const save = async (vault: Vault): Promise<Bytes> => {
  const line = encode(`${JSON.stringify(vault.header)}\n`)
  const text = encode(JSON.stringify({ items: vault.items }))
  const spaces = new Uint8Array(BLOCK - (text.length % BLOCK)).fill(32) // they hide how long it really is
  const file = join(line, await lock(vault.key, join(text, spaces), line))
  if (!same(await open(file, vault.key), vault)) throw new Error('the saved vault does not open as it was')
  return file
}

export const same = (a: Vault, b: Vault) => equal([a.header, a.items], [b.header, b.items])

/** Goes on with their vault. When it is ours too, the main password that was set last stays, like any value. */
export const mergeCopies = (ours: Vault, theirs: Vault): Vault => {
  const later = ours.header.vault === theirs.header.vault && compare(ours.header.password.stamp, theirs.header.password.stamp) > 0
  return { header: later ? ours.header : theirs.header, key: theirs.key, items: merge(ours.items, theirs.items) }
}
