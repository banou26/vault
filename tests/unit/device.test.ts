import '../weak'

import * as argon2 from '@noble/hashes/argon2.js'
import { beforeEach, expect, test, vi } from 'vitest'

import type { Device, Fkn } from '../../src/vault/device'
import { type Bytes, create, open, Refused, type Vault } from '../../src/vault/file'
import type { Fields } from '../../src/vault/items'
import { account, computer, makePasskey, touch } from '../fakes'

const PASSWORD = 'correct horse battery staple'
const NEW = 'a new main password'

/** Every look at the clock is a millisecond later, so what comes later in a test is later. `skew` is how far the clock is off. */
const clock = { now: 1_766_400_000_000, skew: 0 }
beforeEach(() => {
  clock.skew = 0
  vi.spyOn(Date, 'now').mockImplementation(() => (clock.now += 1) + clock.skew)
})

const refused = (why: Refused['why']) => expect.objectContaining({ why })
const shows = async (device: Device) => Object.fromEntries((await device.list()).filter(({ deleted }) => !deleted).map(({ id, fields }) => [id, fields]))
const password = async (device: Device, id = 'bank') => (await shows(device))[id]?.password
const earlier = async (device: Device, id = 'bank', field = 'password') => (await device.earlier(id)).filter((one) => one.field === field).map(({ value }) => value)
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
  expect(await password(device)).toBe('number 20')
  expect(await earlier(device)).toEqual(Array.from({ length: 9 }, (_, at) => `number ${19 - at}`))
  expect(await earlier(device, 'bank', 'name'), 'what stays the same is not written again').toEqual([])
  await device.set('bank', { password: null })
  expect(await shows(device)).toEqual({ bank: { name: 'Bank' } })
  expect((await earlier(device))[0], 'also what was taken away').toBe('number 20')
  await device.set('bank', { password: 'again' })
  expect((await earlier(device))[0], 'nothing is no value').toBe('number 20')
  const before = await device.backup()
  await device.set('bank', { name: 'Bank', password: undefined, notes: null })
  expect(await device.backup(), 'nothing differs, so nothing is written').toBe(before)
})

test('a backup brings back what is missing and overwrites nothing', async () => {
  const device = await begin(PASSWORD, { bank: { username: 'me', password: 'first' }, erased: { password: 'one' }, deleted: { password: 'two' } })
  const backup = (await device.backup())!
  await device.set('bank', { username: null, password: 'second' })
  await device.set('deleted', { password: 'three' })
  await device.remove('deleted')
  await device.set('erased', { password: 'four' })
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
  const settings = { kind: [[...at, 'settings']], lockAfter: [[...at, 5]] }
  const body = { items: { shop: { password: [[...at, 'secret']], notes: [], name: [[...at, 'Shop']] }, settings } }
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
  const file = { mail: { name: 'Mail', password: 'one', notes: undefined }, note: { name: 'Note' } }
  await device.add(file)
  await device.set('mail', { password: 'changed here', notes: 'typed here' })
  await device.remove('note')
  const before = await device.backup()
  await device.add(file)
  expect(await shows(device)).toEqual({ mail: { name: 'Mail', password: 'changed here', notes: 'typed here' } })
  expect(await device.backup()).toBe(before)
  await device.add({ mail: { password: 'newer in the file' } })
  expect(await password(device, 'mail')).toBe('newer in the file')
  await device.erase('note')
  await device.add(file)
  expect(await shows(device), 'what was erased is new again').toMatchObject({ note: { name: 'Note' } })
})

test('a file gives a login that is there no more websites', async () => {
  const device = await begin()
  const bank = { username: 'me', password: 'mine', 'site https://bank.example': true }
  await device.add({ bank })
  const other = { ...bank, password: 'theirs', 'site https://theirs.example': true }
  await device.add({ bank: other, shop: other })
  expect(await shows(device)).toEqual({ bank: { ...bank, password: 'theirs' }, shop: other })
  await device.remove('bank')
  await device.add({ bank: other })
  await device.restore('bank')
  expect(await shows(device)).toMatchObject({ bank: { ...bank, password: 'theirs' } })
  await device.erase('bank')
  await device.add({ bank: other })
  expect(await shows(device), 'what was erased is new again').toEqual({ bank: other, shop: other })
})

test('what comes from a file never covers what was typed on another device', async () => {
  const { mine, laptop, phone } = await pair()
  const [backup, file] = [(await laptop.backup())!, { mail: { name: 'Mail', password: 'from the file' } }]
  await laptop.add(file)
  await laptop.set('mail', { password: 'typed' })
  await laptop.sync(mine.fkn)
  await phone.set('bank', { password: 'typed' })
  await laptop.erase('bank')
  await laptop.bringBack(backup)
  expect(await password(laptop)).toBe('first')
  const desktop = await begin('another one')
  await desktop.add(file) // the same file on a new computer, which only then meets the vault that is there
  await desktop.join(mine.fkn, PASSWORD, (await mine.fkn.look())!)
  await settle(mine.fkn, desktop, phone, laptop)
  expect(await shows(desktop)).toEqual({ bank: { name: 'Bank', password: 'typed' }, mail: { name: 'Mail', password: 'typed' } })
  expect(await earlier(desktop, 'mail'), 'a value that stands there twice shows once').toEqual(['from the file'])
  expect((await desktop.earlier('mail'))[0]!.at, 'and it has a date').toBeCloseTo(clock.now, -5)
})

test('of two files the later one shows', async () => {
  const { mine, laptop, phone } = await pair()
  for (const id of 'abcdefgh') {
    clock.skew = 0
    await laptop.add({ [id]: { password: 'in January' } })
    clock.skew = 90 * 86_400_000
    await phone.add({ [id]: { password: 'in March' } })
  }
  await settle(mine.fkn, laptop, phone)
  for (const id of 'abcdefgh') expect(await password(laptop, id)).toBe('in March')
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
  for (const password of ['a slip', 'on the laptop']) await laptop.set('bank', { password })
  await phone.set('bank', { password: 'on the phone' })
  await settle(mine.fkn, phone, laptop)
  expect(await password(laptop)).toBe('on the phone')
  expect(await earlier(laptop)).toEqual(['on the laptop', 'a slip', 'first'])
})

test('what was just typed shows even with a clock far behind', async () => {
  const { mine, laptop, phone } = await pair()
  clock.skew = 9_000_000
  await phone.set('bank', { password: 'from the future' })
  await settle(mine.fkn, phone, laptop)
  clock.skew = -9_000_000
  await laptop.set('bank', { password: 'typed now' })
  await settle(mine.fkn, laptop, phone)
  expect(await password(phone)).toBe('typed now')
})

test('a deleted login keeps what another device changed, and comes back whole', async () => {
  const { mine, laptop, phone } = await pair()
  await laptop.remove('bank')
  await phone.set('bank', { password: 'second' })
  await settle(mine.fkn, laptop, phone)
  expect(await phone.list()).toEqual([{ id: 'bank', deleted: true, fields: { name: 'Bank', password: 'second' } }])
  await phone.restore('bank')
  await laptop.set('bank', { username: 'me' })
  await settle(mine.fkn, laptop, phone)
  expect(await shows(laptop)).toEqual({ bank: { name: 'Bank', username: 'me', password: 'second' } })
  await laptop.remove('bank')
  await laptop.set('bank', { username: 'you' }) // the form was still open
  expect(await shows(laptop)).toEqual({ bank: { name: 'Bank', username: 'you', password: 'second' } })
})

test('erasing takes what was there, on every device, and nothing that nobody saw', async () => {
  const { mine, laptop, phone } = await pair()
  await laptop.remove('bank')
  await laptop.erase('bank')
  await settle(mine.fkn, laptop, phone)
  expect(await phone.list()).toEqual([])
  expect(JSON.stringify((await open(mine.file!, phone.key()!)).items)).not.toMatch(/first|Bank|true/)

  await laptop.set('shop', { name: 'Shop', username: 'me', password: 'first' })
  await settle(mine.fkn, laptop, phone)
  const backup = (await laptop.backup())!
  await phone.set('shop', { password: 'on the phone' })
  await laptop.set('shop', { password: 'on the laptop', username: null })
  await laptop.erase('shop')
  await settle(mine.fkn, laptop, phone)
  expect(await phone.list()).toEqual([{ id: 'shop', deleted: false, fields: { password: 'on the phone' } }])
  await phone.bringBack(backup)
  expect(await shows(phone), 'a backup has the rest').toEqual({ shop: { name: 'Shop', username: 'me', password: 'on the phone' } })
})

test('no two changes have one stamp, also when a device starts again from a backup', async () => {
  const { mine, laptop, phone } = await pair()
  clock.skew = 9_000_000
  await laptop.set('bank', { password: 'from the future' })
  clock.skew = 0
  const backup = (await laptop.backup())!
  await laptop.set('bank', { password: 'second' })
  await settle(mine.fkn, laptop, phone)
  await laptop.forget()
  await laptop.startFrom(backup, PASSWORD)
  await laptop.set('bank', { password: 'third' })
  await settle(mine.fkn, laptop, phone)
  const all = [await password(laptop), ...(await earlier(laptop))]
  expect(all.sort()).toEqual(['first', 'from the future', 'second', 'third'])
})

test('two copies of one browser profile lose nothing', async () => {
  const { mine, laptop } = await pair()
  const disk = { file: (await laptop.backup())! }
  const twins = [computer(disk).window(), computer(disk).window()] as const
  vi.spyOn(Date, 'now').mockReturnValue(clock.now + 1) // both type in the same millisecond
  for (const [at, twin] of twins.entries()) {
    await twin.unlock(PASSWORD)
    await twin.set('bank', { password: `twin ${at}` })
  }
  await settle(mine.fkn, ...twins)
  expect(await earlier(twins[0])).toHaveLength(2)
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

test('others who are always quicker end a sync, and the change still waits', async () => {
  const { mine, laptop } = await pair()
  await laptop.set('bank', { password: 'second' })
  let tries = 0
  expect((await laptop.sync({ ...mine.fkn, write: async () => ((tries += 1), null) })).state).toBe('busy')
  expect([tries, (await laptop.status()).unsent]).toEqual([5, true])
})

test('a copy that comes to this device in the middle of a sync is not taken for the one that was sent', async () => {
  const { mine, laptop } = await pair()
  const backup = (await laptop.backup())!
  const goBack = async () => {
    await laptop.forget()
    await laptop.startFrom(backup, PASSWORD)
  }
  await laptop.changePassword(NEW)
  await laptop.set('bank', { password: 'second' })
  mine.race = goBack
  await laptop.sync(mine.fkn)
  laptop.lock()
  await laptop.unlock(NEW)
  expect(await password(laptop)).toBe('second')

  const pc = computer()
  const [tab, other] = [pc.window(), pc.window()]
  await tab.unlockFrom(mine.fkn, NEW)
  const { read } = pc.store
  vi.spyOn(pc.store, 'read').mockImplementationOnce(read).mockImplementationOnce(async () => {
    await other.forget()
    await other.startFrom(backup, PASSWORD)
    return read()
  })
  await tab.sync(mine.fkn) // it reads the disk twice, and in between another window went on with the backup
  expect((await open(mine.file!, NEW)).items.bank!.password![0]![2]).toBe('second')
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

test('a vault that was taken off a device stays off', async () => {
  const { mine, laptop, phone } = await pair()
  const syncsWhile = (work: () => Promise<unknown>) => {
    const read = vi.fn(mine.fkn.read).mockImplementationOnce(async () => (await work(), mine.fkn.read()))
    return laptop.sync({ ...mine.fkn, read })
  }
  await phone.set('bank', { username: 'me' })
  await phone.sync(mine.fkn)
  expect((await syncsWhile(laptop.forget)).state).toBe('locked')
  expect((await laptop.status()).vault).toBe(false)
  await laptop.create(PASSWORD)
  await laptop.join(mine.fkn, PASSWORD, (await mine.fkn.look())!)
  await phone.set('bank', { username: 'you' })
  await phone.sync(mine.fkn)
  expect((await syncsWhile(() => laptop.forget().then(() => laptop.create('a new one')))).state).toBe('other')
  expect(await shows(laptop), 'and it does not come into a new one').toEqual({})

  const { disk, window } = computer({ file: (await phone.backup())! })
  const [popup, tab] = [window(), window()]
  await tab.unlock(PASSWORD)
  await popup.forget()
  expect((await tab.sync(mine.fkn)).state, 'a window still has the key').toBe('locked')
  expect(disk.kept).toEqual({})
  await expect(popup.unlockFrom(account().fkn, PASSWORD)).rejects.toThrow(refused('empty'))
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
  clock.skew = 9_000_000
  await laptop.changePassword('the first one')
  await settle(mine.fkn, laptop, phone)
  clock.skew = 0
  await phone.changePassword('the last one')
  await settle(mine.fkn, phone, laptop)
  for (const device of [phone, laptop]) {
    device.lock()
    await device.unlock('the last one')
  }
})

test('a refusal says when the main password that it takes was set', async () => {
  const { mine, laptop, phone } = await pair()
  const since = (asked: Promise<unknown>) => asked.then(() => 'opened', (error: Refused) => error.since)
  const backup = (await laptop.backup())!
  const before = await since(laptop.unlock(NEW))
  clock.skew = 9_000_000
  await laptop.changePassword(NEW)
  const after = await since(laptop.unlock(PASSWORD))
  expect(after).toBeGreaterThanOrEqual((before as number) + 9_000_000)
  expect(await since(laptop.unlockFrom(mine.fkn, PASSWORD)), 'the copy at FKN still opens with it').toBe(after)
  await laptop.sync(mine.fkn)
  expect(await since(phone.unlockFrom(mine.fkn, PASSWORD)), 'this device has not heard of the new one').toBe(after)
  expect(await since(computer().window().startFrom(backup, NEW))).toBe(before)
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

// a passkey

/** Whether a touch opens this window's vault. */
const opensWithTouch = async (device: Device) => {
  device.lock()
  await (await touch(device)).unlock()
  return (await device.status()).open
}

test('a passkey opens the vault, with another question each time, and no old copy of the disk opens with a later answer', async () => {
  const { disk, window } = computer()
  const device = window()
  await device.create(PASSWORD)
  await device.set('bank', { password: 'first' })
  await makePasskey(device)
  const copies = [disk.kept]
  for (let times = 0; times < 3; times += 1) {
    device.lock()
    const { answer, later, unlock } = await touch(device)
    await unlock()
    expect(await password(device)).toBe('first')
    copies.push(disk.kept)
    const [before, after] = copies.slice(-2).map((kept) => computer(structuredClone(kept)).window()) as [Device, Device]
    const next = { question: new Uint8Array(32), answer: later }
    await expect(before.unlockWith(later, next)).rejects.toThrow(refused('password'))
    await expect(after.unlockWith(answer, next)).rejects.toThrow(refused('password'))
    await after.unlockWith(later, next)
    expect(await password(after)).toBe('first')
  }
  expect(new Set(copies.map(({ passkey }) => passkey!.question.toHex())).size).toBe(4)
  const { locked: _, ...asks } = disk.kept.passkey!
  expect((await device.status()).passkey, 'a page gets what it has to ask, and not what is locked').toStrictEqual(asks)
})

test('it stays through every change and sync, and a new main password does not touch it', async () => {
  const { mine, laptop, phone } = await pair()
  await makePasskey(laptop)
  const isSent = { shared: true, unsent: false }
  expect(await laptop.status(), 'and what is known of FKN stays, too').toMatchObject(isSent)
  await laptop.set('bank', { password: 'second' })
  expect(await opensWithTouch(laptop)).toBe(true)
  await laptop.sync(mine.fkn)
  expect(await opensWithTouch(laptop), 'after it was sent').toBe(true)
  expect(await laptop.status()).toMatchObject(isSent)
  await phone.changePassword(NEW)
  await settle(mine.fkn, phone, laptop)
  expect(await opensWithTouch(laptop), 'after another device changed the main password').toBe(true)
  await phone.changePassword('a third one')
  await phone.sync(mine.fkn)
  laptop.lock()
  await laptop.unlockFrom(mine.fkn, 'a third one')
  expect(await opensWithTouch(laptop), 'after the new one came in with it').toBe(true)
  await laptop.changePassword(PASSWORD)
  expect(await opensWithTouch(laptop)).toBe(true)
  await settle(mine.fkn, laptop, phone)
  expect((await phone.status()).passkey, 'it is for one device').toBeUndefined()

  const before = await laptop.status()
  await laptop.dropPasskey()
  expect(await laptop.status()).toEqual({ ...before, passkey: undefined })
  await laptop.unlock(PASSWORD)
})

test('it goes with its vault, and opens no other one', async () => {
  const { mine } = await pair()
  const { disk, window } = computer()
  const device = window()
  await device.create('another one')
  await makePasskey(device)
  const { unlock } = await touch(device)
  await device.join(mine.fkn, PASSWORD, (await mine.fkn.look())!)
  expect(disk.kept.passkey).toBeUndefined()
  await expect(unlock()).rejects.toThrow(refused('password'))

  await makePasskey(device)
  const late = await touch(device)
  const tab = window()
  await tab.unlock(PASSWORD)
  await device.forget()
  await device.create('a third one')
  expect(disk.kept.passkey).toBeUndefined()
  await expect(makePasskey(tab), 'its key is for the vault before').rejects.toThrow(refused('password'))
  device.lock()
  await expect(late.unlock()).rejects.toThrow(refused('password'))
  await expect(makePasskey(device), 'only an open vault can be given one').rejects.toThrow(refused('password'))
  expect(await device.status()).toMatchObject({ open: false, passkey: undefined })
})

test('of two windows that ask at the same time one opens, and an edit in another one stays', async () => {
  const { window } = computer()
  const [popup, one, other] = [window(), window(), window()]
  await popup.create(PASSWORD)
  await makePasskey(popup)
  const [first, second] = [await touch(one), await touch(other)]
  const came = await Promise.allSettled([first.unlock(), second.unlock(), popup.set('bank', { password: 'first' })])
  expect(came).toMatchObject([{ status: 'fulfilled' }, { reason: { why: 'password' } }, { status: 'fulfilled' }])
  expect([(await other.status()).open, await password(one)]).toEqual([false, 'first'])
  expect(await opensWithTouch(other), 'the next time').toBe(true)
  await Promise.all([one.set('bank', { password: 'second' }), popup.dropPasskey()])
  expect([(await popup.status()).passkey, await password(one)]).toEqual([undefined, 'second'])
  await Promise.all([one.set('bank', { password: 'third' }), makePasskey(popup)])
  expect([await opensWithTouch(popup), await password(one)]).toEqual([true, 'third'])
})

test('a stop before the disk has the new question leaves the one that opens', async () => {
  const { store, window } = computer()
  const device = window()
  await device.create(PASSWORD)
  await makePasskey(device)
  device.lock()
  const { unlock } = await touch(device)
  vi.spyOn(store, 'write').mockRejectedValueOnce(new Error('no room'))
  await expect(unlock()).rejects.toThrow('no room')
  expect(await opensWithTouch(device)).toBe(true)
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

test('a copy here that does not open is not blamed on the one at FKN', async () => {
  const { mine, laptop } = await pair()
  const { disk, window } = computer({ file: (await laptop.backup())! })
  const tab = window()
  await tab.unlock(PASSWORD)
  await laptop.set('bank', { password: 'second' })
  await laptop.sync(mine.fkn)
  disk.kept.file!.set([0], disk.kept.file!.length - 1)
  await expect(tab.sync(mine.fkn)).rejects.toThrow(refused('damaged'))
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
  theirs.put((await laptop.backup())!)
  expect((await popup.sync(theirs.fkn)).state, 'and it calls nothing another vault').toBe('locked')
  await expect(popup.set('shop', { password: 'new' })).rejects.toThrow(refused('password'))
  expect((await tab.sync(own.fkn)).state).toBe('other')
  expect(mine.writes).toBe(1)
})
