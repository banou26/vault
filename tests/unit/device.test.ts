import '../weak'

import * as argon2 from '@noble/hashes/argon2.js'
import { expect, test, vi } from 'vitest'

import type { Device, Fkn } from '../../src/vault/device'
import { type Bytes, create, open, Refused, type Vault } from '../../src/vault/file'
import type { Fields } from '../../src/vault/items'
import { account, computer } from '../fakes'

const PASSWORD = 'correct horse battery staple'
const NEW = 'a new main password'

const refused = (why: Refused['why']) => new Refused(why)
/** Edits in the same millisecond run a little ahead of the clock. */
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 20))
const shows = async (device: Device) => Object.fromEntries((await device.list()).filter(({ deleted }) => !deleted).map(({ id, fields }) => [id, fields]))
const password = async (device: Device, id = 'bank') => (await shows(device))[id]?.password
const begin = async (main = PASSWORD, logins: Record<string, Fields> = {}) => {
  const device = computer().window()
  await device.create(main)
  for (const [id, fields] of Object.entries(logins)) await device.set(id, fields)
  return device
}
/** Two devices that share one vault with one login. */
const pair = async () => {
  const mine = account()
  const laptop = await begin(PASSWORD, { bank: { name: 'Bank', password: 'first' } })
  expect((await laptop.sync(mine.fkn)).state).toBe('empty')
  expect((await laptop.sync(mine.fkn, null)).state).toBe('done')
  const phone = computer().window()
  await phone.unlockFrom(mine.fkn, PASSWORD)
  return { mine, laptop, phone }
}
const settle = async (fkn: Fkn, ...devices: Device[]) => {
  for (const device of [...devices, ...devices]) expect((await device.sync(fkn)).state).toBe('done')
  const [first, ...others] = await Promise.all(devices.map((device) => device.backup()))
  for (const other of others) expect(Buffer.compare(other!, first!), 'every device has the same bytes').toBe(0)
}

const text = (line: string): Bytes => new TextEncoder().encode(line)
/** A file with whatever is in its body. */
const written = async ({ header, key }: Vault, body: unknown): Promise<Bytes> => {
  const [line, iv] = [text(`${JSON.stringify(header)}\n`), crypto.getRandomValues(new Uint8Array(12))]
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt'])
  const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: line }, aes, text(JSON.stringify(body)))
  return new Uint8Array(Buffer.concat([line, iv, new Uint8Array(locked)]))
}

// what is in a vault

test('a field remembers its last ten values', async () => {
  const device = await begin(PASSWORD, { bank: { name: 'Bank' } })
  for (let number = 1; number <= 20; number += 1) await device.set('bank', { name: 'Bank', password: `number ${number}` })
  const earlier = await device.earlier('bank', 'password')
  expect(await password(device)).toBe('number 20')
  expect(earlier.map(({ value }) => value)).toEqual(Array.from({ length: 9 }, (_, at) => `number ${19 - at}`))
  expect(await device.earlier('bank', 'name'), 'what stays the same is not written again').toEqual([])
  await device.set('bank', { password: null })
  expect(await shows(device)).toEqual({ bank: { name: 'Bank' } })
  expect((await device.earlier('bank', 'password'))[0]!.value).toBe('number 20')
})

test('a backup brings back what is missing and overwrites nothing', async () => {
  const device = await begin(PASSWORD, { bank: { username: 'me', password: 'first' }, erased: { password: 'one' }, deleted: { password: 'two' } })
  const backup = (await device.backup())!
  await device.set('bank', { username: null, password: 'second' })
  await device.set('deleted', { password: 'three' })
  await device.remove('deleted')
  await device.erase('erased')
  await device.changePassword(NEW)
  await device.bringBack(backup)
  expect(await shows(device)).toEqual({ bank: { password: 'second' }, erased: { password: 'one' }, deleted: { password: 'three' } })

  const other = await begin('somebody else')
  await expect(other.bringBack(backup)).rejects.toThrow(refused('other'))
  await other.bringBack(backup, PASSWORD)
  expect(await password(other)).toBe('first')
  const fresh = computer().window()
  await fresh.startFrom(backup, PASSWORD)
  expect(await password(fresh)).toBe('first')
  await expect(fresh.startFrom(backup, PASSWORD), 'a vault is never replaced').rejects.toThrow(refused('other'))
})

test('a file that was not saved well replaces nothing', async () => {
  const device = await begin(PASSWORD, { bank: { password: 'first' } })
  const before = await device.backup()
  const broken = vi.spyOn(crypto.subtle, 'encrypt').mockResolvedValue(new ArrayBuffer(4112))
  await expect(device.set('bank', { password: 'second' })).rejects.toThrow()
  broken.mockRestore()
  expect(await device.backup()).toBe(before)
})

test('what another program or a later version wrote is kept, and only logins are shown', async () => {
  const [mine, at] = [account(), [1766400000000, 'a1b2c3d4']]
  const vault = await create(PASSWORD, 'a1b2c3d4')
  const settings = { fields: { kind: [['settings', at]], lockAfter: [[5, at]] } }
  const body = { items: { shop: { fields: { password: [['secret', at]], notes: [], name: [['Shop', at]] }, gone: {} }, settings } }
  mine.put(await written(vault, body))
  const phone = computer().window()
  await phone.unlockFrom(mine.fkn, PASSWORD)
  expect(await shows(phone)).toEqual({ shop: { name: 'Shop', password: 'secret' } })
  mine.put(await written(vault, body))
  await phone.sync(mine.fkn)
  expect(mine.writes, 'another form alone is no reason to write').toBe(0)
  await phone.set('shop', { password: 'changed' })
  expect((await open((await phone.backup())!, phone.key()!)).items.settings).toEqual(settings)
})

test('importing a file again changes nothing', async () => {
  const device = await begin()
  const file = { mail: { name: 'Mail', password: 'one' }, note: { name: 'Note' } }
  await device.add(file)
  await device.set('mail', { password: 'changed here' })
  await device.remove('note')
  const before = (await device.backup())!
  await device.add(file)
  expect(await shows(device)).toEqual({ mail: { name: 'Mail', password: 'changed here' } })
  expect(await device.backup()).toBe(before)
  const { items } = await open(before, PASSWORD)
  expect(items.note!.fields.name![0]![1], 'an import is one change').toEqual(items.mail!.fields.name![0]![1])
})

// two devices

test('different fields of one login both change', async () => {
  const { mine, laptop, phone } = await pair()
  await laptop.set('bank', { username: 'me' })
  await phone.set('bank', { password: 'second' })
  await settle(mine.fkn, laptop, phone)
  expect(await shows(laptop)).toEqual({ bank: { name: 'Bank', username: 'me', password: 'second' } })
})

test('of two new passwords the later shows and the other stays', async () => {
  const { mine, laptop, phone } = await pair()
  await laptop.set('bank', { password: 'on the laptop' })
  await aMoment()
  await phone.set('bank', { password: 'on the phone' })
  await settle(mine.fkn, phone, laptop)
  expect(await password(laptop)).toBe('on the phone')
  expect((await laptop.earlier('bank', 'password')).map(({ value }) => value)).toEqual(['on the laptop', 'first'])
})

test('what was just typed shows even with a clock far behind', async () => {
  const { mine, laptop, phone } = await pair()
  const { now } = Date
  try {
    Date.now = () => now() + 9_000_000
    await phone.set('bank', { password: 'from the future' })
    await settle(mine.fkn, phone, laptop)
    Date.now = () => 5
    await laptop.set('bank', { password: 'typed now' })
  } finally {
    Date.now = now
  }
  await settle(mine.fkn, laptop, phone)
  expect(await password(phone)).toBe('typed now')
})

test('a deleted login comes back with a change nobody saw, and an erased one stays away', async () => {
  const { mine, laptop, phone } = await pair()
  await phone.set('bank', { password: 'second' })
  await laptop.remove('bank')
  expect(await shows(laptop)).toEqual({})
  await laptop.restore('bank')
  expect(await password(laptop)).toBe('first')
  await laptop.remove('bank')
  await aMoment()
  await phone.set('bank', { password: 'third' })
  await settle(mine.fkn, laptop, phone)
  expect(await password(laptop)).toBe('third')
  await laptop.erase('bank')
  await settle(mine.fkn, laptop, phone)
  expect(await phone.list()).toEqual([])
  expect(JSON.stringify((await open(mine.file!, phone.key()!)).items)).not.toContain('third')
})

test('no two changes have one stamp, also when a device starts again from a backup', async () => {
  const { mine, laptop, phone } = await pair()
  const now = vi.spyOn(Date, 'now').mockReturnValue(9_999_999_999_999)
  await laptop.set('bank', { username: 'me' })
  now.mockRestore()
  const backup = (await laptop.backup())!
  await laptop.set('bank', { password: 'second' })
  await settle(mine.fkn, laptop, phone)
  await laptop.forget()
  await laptop.startFrom(backup, PASSWORD)
  await laptop.set('bank', { password: 'third' })
  await settle(mine.fkn, laptop, phone)
  expect([await password(laptop), ...(await laptop.earlier('bank', 'password')).map(({ value }) => value)].sort()).toEqual(['first', 'second', 'third'])
})

test('two copies of one browser profile lose nothing', async () => {
  const { mine, laptop } = await pair()
  const disk = { file: (await laptop.backup())! }
  const twins = [computer(disk).window(), computer(disk).window()] as const
  const { now } = Date
  try {
    Date.now = () => 9_999_999_999_999
    for (const [at, twin] of twins.entries()) {
      await twin.unlock(PASSWORD)
      await twin.set('bank', { password: `twin ${at}` })
    }
  } finally {
    Date.now = now
  }
  await settle(mine.fkn, ...twins)
  expect(await twins[0].earlier('bank', 'password')).toHaveLength(2)
})

test('a write that lands in between, and an edit during the upload', async () => {
  const { mine, laptop, phone } = await pair()
  await laptop.set('a', { password: 'a' })
  await phone.set('b', { password: 'b' })
  mine.race = async () => {
    await phone.sync(mine.fkn)
    mine.race = () => laptop.set('c', { password: 'c' })
  }
  expect((await laptop.sync(mine.fkn)).state).toBe('done')
  expect(await laptop.status()).toEqual({ vault: true, open: true, shared: true, unsent: false })
  await phone.sync(mine.fkn)
  expect(Object.keys(await shows(phone)).sort()).toEqual(['a', 'b', 'bank', 'c'])
})

test('whoever learns nothing writes nothing', async () => {
  const { mine, laptop, phone } = await pair()
  // both take in the other's change on their own, so both hold the same under different bytes
  const [one, two] = [account('one'), account('two')]
  await laptop.set('bank', { password: 'second' })
  await phone.set('bank', { username: 'me' })
  one.put((await phone.backup())!)
  two.put((await laptop.backup())!)
  await laptop.sync(one.fkn)
  await phone.sync(two.fkn)
  expect(await shows(laptop)).toEqual(await shows(phone))
  await laptop.sync(mine.fkn)
  const { writes } = mine
  await settle(mine.fkn, phone, laptop)
  expect(mine.writes).toBe(writes)
})

test('an answer that got lost changes nothing', async () => {
  const { mine, laptop } = await pair()
  await laptop.set('bank', { password: 'second' })
  mine.put((await laptop.backup())!)
  expect((await laptop.sync(mine.fkn)).state).toBe('done')
  expect([mine.writes, (await laptop.status()).unsent]).toEqual([1, false])
})

test('a locked device only sends', async () => {
  const { mine, laptop, phone } = await pair()
  await laptop.set('bank', { password: 'second' })
  laptop.lock()
  expect((await laptop.sync(mine.fkn)).state).toBe('done')
  await phone.sync(mine.fkn)
  await phone.set('bank', { username: 'me' })
  await phone.sync(mine.fkn)
  const { writes } = mine
  expect((await laptop.sync(mine.fkn)).state).toBe('locked')
  expect(mine.writes).toBe(writes)
  await expect(laptop.list()).rejects.toThrow(refused('password'))
  await laptop.unlock(PASSWORD)
  await settle(mine.fkn, laptop, phone)

  await phone.set('bank', { username: 'you' })
  await phone.sync(mine.fkn)
  const { read } = mine.fkn
  await laptop.sync({ ...mine.fkn, read: () => (laptop.lock(), read()) })
  expect((await laptop.status()).open, 'it stays locked when that happens in the middle').toBe(false)
})

// the main password

test('a new main password reaches every device, and none asks for a second one', async () => {
  const { mine, laptop, phone } = await pair()
  await laptop.changePassword(NEW)
  await phone.set('bank', { username: 'me' })
  await phone.sync(mine.fkn)
  await phone.set('bank', { password: 'typed offline' })
  const key = phone.key()!
  phone.lock()
  await laptop.sync(mine.fkn) // takes in a copy that still has the old one
  await phone.unlock(PASSWORD) // with no network the old one still opens what is here
  phone.lock()
  await expect(phone.unlock(NEW)).rejects.toThrow(refused('password'))
  await phone.unlockFrom(mine.fkn, NEW)
  await settle(mine.fkn, phone, laptop)
  expect(await password(laptop)).toBe('typed offline')
  phone.lock()
  await expect(phone.unlock(PASSWORD)).rejects.toThrow(refused('password'))
  await expect(phone.unlockFrom(mine.fkn, PASSWORD)).rejects.toThrow(refused('password'))
  await phone.unlock(NEW)
  phone.lock()
  await phone.unlock(key) // what a finger opens stays good
})

test('of two new main passwords the later stays, whatever the clocks say', async () => {
  const { mine, laptop, phone } = await pair()
  const { now } = Date
  try {
    Date.now = () => now() + 9_000_000
    await laptop.changePassword('the first one')
    await settle(mine.fkn, laptop, phone)
  } finally {
    Date.now = now
  }
  await phone.changePassword('the last one')
  await settle(mine.fkn, phone, laptop)
  for (const device of [phone, laptop]) {
    device.lock()
    await device.unlock('the last one')
  }
})

test('the main password before does not open a device that has a new one', async () => {
  const { mine, laptop } = await pair()
  await laptop.changePassword(NEW) // and it does not get to FKN
  laptop.lock()
  await expect(laptop.unlockFrom(mine.fkn, PASSWORD)).rejects.toThrow(refused('password'))
  expect((await laptop.status()).open).toBe(false)
  await laptop.unlock(NEW)
})

test('a new main password is tried before it takes the place of the one before', async () => {
  const device = await begin()
  const { encrypt } = crypto.subtle
  vi.spyOn(crypto.subtle, 'encrypt').mockImplementationOnce(async (...args: Parameters<typeof encrypt>) => {
    const locked = new Uint8Array(await encrypt.apply(crypto.subtle, args))
    locked[3]! ^= 1
    return locked.buffer
  })
  await expect(device.changePassword(NEW)).rejects.toThrow()
  device.lock()
  await device.unlock(PASSWORD)
})

test('only a wrong password is called one', async () => {
  const device = await begin()
  device.lock()
  vi.mocked(argon2.argon2id).mockImplementationOnce(() => {
    throw new RangeError('Array buffer allocation failed')
  })
  await expect(device.unlock(PASSWORD)).rejects.toThrow(RangeError)
})

// what may not be written over

test('another vault is left alone until the person says what happens', async () => {
  const { mine, laptop } = await pair()
  const tablet = await begin('another one', { shop: { password: 'shop' } })
  expect((await tablet.sync(mine.fkn)).state).toBe('other')
  await expect(tablet.unlockFrom(mine.fkn, PASSWORD)).rejects.toThrow(refused('other'))
  await expect(tablet.other(mine.fkn, 'not its password')).rejects.toThrow(refused('password'))
  const { version, logins } = await tablet.other(mine.fkn, PASSWORD)
  expect(logins).toEqual([{ id: 'bank', deleted: false, fields: { name: 'Bank', password: 'first' } }])
  expect([mine.writes, await shows(tablet)]).toEqual([1, { shop: { password: 'shop' } }])
  await expect(tablet.join(mine.fkn, PASSWORD, 'one that nobody looked at')).rejects.toThrow(refused('other'))
  await tablet.join(mine.fkn, PASSWORD, version)
  await settle(mine.fkn, tablet, laptop)
  expect(Object.keys(await shows(laptop))).toEqual(['bank', 'shop'])
  tablet.lock()
  await tablet.unlock(PASSWORD)

  const third = await begin('a third one')
  expect((await third.sync(mine.fkn, await mine.fkn.look())).state).toBe('done')
  expect((await laptop.sync(mine.fkn)).state).toBe('other')
  expect(Object.keys(await shows(laptop))).toEqual(['bank', 'shop'])
})

test('the word of the person counts for one version only', async () => {
  const { laptop } = await pair()
  const [theirs, empty] = [account('theirs'), account('empty')]
  theirs.put((await (await begin('theirs')).backup())!)
  const asked = await theirs.fkn.look()
  theirs.put((await (await begin('theirs')).backup())!)
  expect((await laptop.sync(theirs.fkn, asked)).state).toBe('other')
  expect((await laptop.sync(empty.fkn, asked)).state).toBe('empty')
  expect((await laptop.sync(theirs.fkn, null)).state).toBe('other')
  expect([theirs.writes, empty.writes]).toEqual([0, 0])
})

test('a file that does not open is written over only when the person says so', async () => {
  const { mine, laptop } = await pair()
  const damaged = (await laptop.backup())!.slice()
  damaged[damaged.length - 1]! ^= 1
  for (const [file, came] of [[damaged, 'damaged'], [text('nonsense\n'), 'damaged'], [text('null\n'), 'damaged'], [text('{"format":1}\n'), 'damaged'], [text('{"format":2}\n'), 'newer']] as const) {
    mine.put(file)
    await laptop.set('bank', { username: came })
    expect((await laptop.sync(mine.fkn)).state).toBe(came)
  }
  expect(mine.writes).toBe(1)
  mine.unreadable = true
  await expect(computer().window().unlockFrom(mine.fkn, PASSWORD)).rejects.toThrow(refused('damaged'))
  const { state, version } = await laptop.sync(mine.fkn)
  expect([state, mine.writes]).toEqual(['damaged', 1])
  expect((await laptop.sync(mine.fkn, version)).state).toBe('done')
  expect([mine.writes, mine.file]).toEqual([2, await laptop.backup()])
})

// several windows of one device

test('windows see one vault, and one that is locked or was taken away stays shut', async () => {
  const { window } = computer()
  const [popup, tab] = [window(), window()]
  await popup.create(PASSWORD)
  await expect(tab.create('a second vault')).rejects.toThrow(refused('other'))
  await tab.unlock(popup.key()!)
  await Promise.all([popup.set('a', { password: 'a' }), tab.set('b', { password: 'b' }), popup.set('c', { password: 'c' })])
  expect(await shows(tab)).toEqual({ a: { password: 'a' }, b: { password: 'b' }, c: { password: 'c' } })
  await popup.forget()
  expect(await tab.status()).toMatchObject({ vault: false, unsent: false })
  await expect(tab.set('d', { password: 'd' })).rejects.toThrow(refused('password'))
  await tab.create(PASSWORD)
  expect(await shows(tab)).toEqual({})
})

test('an upload of the vault before says nothing about the one after', async () => {
  const { mine, laptop } = await pair()
  const [theirs, { disk, window }] = [account(), computer()]
  theirs.put((await laptop.backup())!)
  const [popup, tab] = [window(), window()]
  await popup.create('mine')
  await popup.set('shop', { password: 'shop' })
  const own = account('own')
  own.race = async () => {
    await tab.unlock(popup.key()!)
    await tab.join(theirs.fkn, PASSWORD, (await theirs.fkn.look())!)
  }
  await popup.sync(own.fkn, null)
  expect(disk.kept.seen?.version).toBe(await theirs.fkn.look())
  expect((await popup.status()).open, 'its key was for the vault before').toBe(false)
  await expect(popup.set('shop', { password: 'new' })).rejects.toThrow(refused('password'))
  expect((await tab.sync(own.fkn)).state).toBe('other')
  expect(mine.writes).toBe(1)
})
