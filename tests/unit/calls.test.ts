import { StorageConflictError, StorageLockedError, StorageNotFoundError } from '@fkn/lib/cloud/fs/errors'
import { E2E_INTEGRITY_MESSAGE, E2E_RETIRED_FORMAT_MESSAGE, E2E_STALE_EPOCH_MESSAGE } from '@fkn/lib/messages'
import { beforeEach, expect, test, vi } from 'vitest'

import { fkn, signIn } from '../../src/fkn/calls'
import { Unreached } from '../../src/vault/vault'

type File = { bytes: Uint8Array, stamp: string, epoch: number }
type Account = { epoch: number, file?: File }

/** A made-up FKN that answers as its documentation says. `cards` is what it asked the person, `press` is whether they do it. */
const here = vi.hoisted(() => ({
  accounts: {} as Record<string, Account>,
  who: undefined as string | undefined,
  open: true,
  press: true,
  cards: [] as string[],
  stamps: 0,
  /** Comes in the place of an answer. */
  instead: undefined as ((name: string) => Promise<unknown> | undefined) | undefined,
}))

vi.mock('@fkn/lib/account', () => ({
  info: async () => (here.who ? { name: here.who } : null),
  login: async () => {
    if (here.who) return true
    here.cards.push('Connect your account')
    if (here.press) here.who = 'Ben'
    return here.press
  },
}))
vi.mock('@fkn/lib/cloud/fs', async () => {
  const mine = () => {
    if (!here.who) throw Error('storage: not connected')
    return here.accounts[here.who]!
  }
  const unlock = async () => {
    if (!here.who) return false
    if (!here.open) here.cards.push('Open your key')
    return (here.open ||= here.press)
  }
  const opened = async () => {
    const account = mine()
    // nobody presses on a page that nobody sees
    if (!here.open) await (here.cards.push('Open your key'), new Promise(() => {}))
    return account
  }
  const answers = {
    list: async () => (mine().file ? [{ path: 'another' }, { path: 'vault', updatedAt: mine().file!.stamp }] : [{ path: 'another' }]),
    encryption: async () => {
      const epoch = here.who ? here.accounts[here.who]!.epoch : null
      return { unlocked: !!here.who && here.open, enrolled: epoch !== null, keyEpoch: epoch }
    },
    readFileSealed: async (path: string) => {
      const { epoch, file } = await opened()
      if (path !== 'vault' || !file) throw new StorageNotFoundError()
      if (file.epoch !== epoch) throw Error(E2E_STALE_EPOCH_MESSAGE)
      return { data: file.bytes, sealedAt: null, updatedAt: file.stamp }
    },
    writeFile: async (path: string, bytes: Uint8Array, { ifUpdatedAt }: { ifUpdatedAt: string | null }) => {
      const account = await opened()
      if (path !== 'vault' || (account.file?.stamp ?? null) !== ifUpdatedAt) throw new StorageConflictError()
      account.file = { bytes, stamp: `2026-12-22 10:00:00.${(here.stamps += 1)}+00`, epoch: account.epoch }
      return account.file.stamp
    },
  }
  const { list, encryption, readFileSealed, writeFile } = Object.fromEntries(
    Object.entries(answers).map(([name, answer]) => [name, (...asked: never[]) => here.instead?.(name) ?? (answer as (...asked: never[]) => unknown)(...asked)]),
  )
  return { ...(await import('@fkn/lib/cloud/fs/errors')), unlock, list, encryption, readFileSealed, promises: { writeFile } }
})

const bytes = (...values: number[]) => new Uint8Array(values)
const calls: [string, () => Promise<unknown>][] = [
  ['look', () => fkn.look()],
  ['read', () => fkn.read()],
  ['write', () => fkn.write(bytes(1), null)],
]

beforeEach(() => {
  Object.assign(here, { accounts: { Ben: { epoch: 7 }, Ada: { epoch: 9 } }, who: 'Ben', open: true, press: true, cards: [], instead: undefined })
})

test('a file goes there and comes back, and only over the version it was made from', async () => {
  expect([await fkn.look(), await fkn.read()]).toEqual([null, null])
  const first = await fkn.write(bytes(1), null)
  expect(await fkn.look()).toBe(first)
  expect(await fkn.read()).toEqual({ version: first, file: bytes(1) })

  expect(await fkn.write(bytes(2), null), 'another device was there first').toBe(null)
  const second = await fkn.write(bytes(2), first)
  expect(await fkn.write(bytes(3), first), 'another device was quicker').toBe(null)
  expect(await fkn.read()).toEqual({ version: second, file: bytes(2) })
})

test('a read says the version of the bytes it brings, also when they are newer than the look before', async () => {
  await fkn.write(bytes(1), null)
  here.instead = (name) => {
    if (name === 'readFileSealed') here.accounts.Ben!.file = { bytes: bytes(2), stamp: 'later', epoch: 7 }
    return undefined
  }
  const there = await fkn.read()
  expect(there).toEqual({ version: await fkn.look(), file: bytes(2) })
})

test('after a reset of the key of FKN the file is there and has no bytes, and can be replaced', async () => {
  const before = await fkn.write(bytes(1), null)
  here.accounts.Ben!.epoch = 8
  const version = await fkn.look()
  expect(version).not.toBe(before)
  expect(await fkn.read()).toEqual({ version })
  const after = await fkn.write(bytes(2), version)
  expect(await fkn.read()).toEqual({ version: after, file: bytes(2) })
})

test.each([
  new StorageNotFoundError('storage: read failed (404)'),
  Error(E2E_INTEGRITY_MESSAGE),
  Error(E2E_RETIRED_FORMAT_MESSAGE),
])('a file that FKN names and cannot give has no bytes, and can be replaced: "%o"', async (error) => {
  const version = await fkn.write(bytes(1), null)
  here.instead = (name) => (name === 'readFileSealed' ? Promise.reject(error) : undefined)
  expect([await fkn.look(), await fkn.read()]).toEqual([version, { version }])
  here.instead = undefined
  const after = await fkn.write(bytes(2), version)
  expect(await fkn.read()).toEqual({ version: after, file: bytes(2) })
})

test('another account has a vault and a name of its own', async () => {
  await fkn.write(bytes(1), null)
  expect(await fkn.name()).toBe('Ben')
  here.who = 'Ada'
  expect([await fkn.look(), await fkn.name()]).toEqual([null, 'Ada'])
  // the documentation says the same of an account that could not be read
  here.who = undefined
  await expect(fkn.name()).rejects.toEqual(new Unreached('silent'))
})

test.each(calls)('%s says that nobody is signed in, or that FKN is locked, and shows no card', async (_, ask) => {
  here.open = false
  await expect(ask()).rejects.toEqual(new Unreached('shut'))
  here.who = undefined
  await expect(ask()).rejects.toEqual(new Unreached('signed out'))
  expect(here.cards).toEqual([])
})

test.each(calls)('%s waits half a minute for an answer', async (_, ask) => {
  vi.useFakeTimers()
  try {
    here.instead = () => new Promise(() => {})
    const asked = ask().catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(29_000)
    expect(await Promise.race([asked, 'waits'])).toBe('waits')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await Promise.race([asked, 'waits'])).toEqual(new Unreached('silent'))
  } finally {
    vi.useRealTimers()
  }
})

test.each([
  ['signed out', Error('storage: not connected')],
  ['signed out', Error('Not signed in')],
  ['shut', new StorageLockedError()],
  ['shut', Error('This account has no encryption keys yet')],
  ['silent', Error('storage: api unreachable')],
  ['silent', Error('storage: read failed (503)')],
  ['silent', Error('storage: write failed (500)')],
  ['silent', TypeError('Failed to fetch')],
  ['silent', TypeError('Content-Length header of network response exceeds response Body.')],
  ['silent', Error('Unexpected error.')],
  ['silent', Error('FKN: the data plane worker is gone')],
  ['silent', Error('storage query failed: 502')],
  ['silent', Error('storage: the signed-in account changed, so this call was not made')],
  ['silent', Error('FKN: the broker was replaced while this call was pending; retry it')],
  ['silent', Error('Superseded key')],
  ['silent', Error('Upload not found')],
] as const)('%s: "%o"', async (why, error) => {
  here.instead = (name) => (name === 'list' ? undefined : Promise.reject(error))
  for (const [, ask] of calls) await expect(ask()).rejects.toEqual(new Unreached(why))
})

test.each(['Storage quota exceeded', 'Object too large', 'storage: ifUpdatedAt is not a stamp'])('"%s" is thrown as it is', async (words) => {
  const error = Error(words)
  here.instead = (name) => (name === 'readFileSealed' || name === 'writeFile' ? Promise.reject(error) : undefined)
  await expect(fkn.read()).rejects.toBe(error)
  await expect(fkn.write(bytes(1), null)).rejects.toBe(error)
})

test('signing in asks for the account, then for its key, and only for what is missing', async () => {
  expect([await signIn(), here.cards]).toEqual([true, []])
  Object.assign(here, { open: false, press: false })
  expect([await signIn(), here.cards]).toEqual([false, ['Open your key']])
  Object.assign(here, { who: undefined, cards: [] })
  expect([await signIn(), here.cards]).toEqual([false, ['Connect your account']])
  Object.assign(here, { press: true, cards: [] })
  expect([await signIn(), here.cards]).toEqual([true, ['Connect your account', 'Open your key']])
  expect(await fkn.look()).toBe(null)
})

test('signing in ends when FKN does not come', async () => {
  vi.useFakeTimers()
  try {
    Object.assign(here, { who: undefined, instead: () => new Promise(() => {}) })
    const asked = signIn().catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await Promise.race([asked, 'waits'])).toEqual(new Unreached('silent'))
    expect(here.cards).toEqual([])
  } finally {
    vi.useRealTimers()
  }
})
