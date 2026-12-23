// Random lives of one vault on several devices: the real code in a made-up world of disks, crashes, accounts and people.
//
//   LIVES=20000 FROM=1 npm run test:lives     so many lives, from this seed on
//
// A life with a problem leaves its steps in test-results/life-<seed>.txt, and so does one that runs alone.
//
// Whatever leaves a window is a promise that the world keeps when it likes. So another window, another device, a change of account or a crash can
// come between any two steps: an upload stops halfway, an answer gets lost, or comes after the vault here was exchanged.
import { mkdir, writeFile } from 'node:fs/promises'

import { expect, test, vi } from 'vitest'

import { type Device, type Fkn, type Kept, startDevice } from '../../src/vault/device'
import { type Bytes, nameOf, open, read, Refused, unlockKey } from '../../src/vault/file'
import { compare, type Items, left } from '../../src/vault/items'
import { newId } from '../../src/vault/login'
import { answerOf, makePasskey, touch } from '../fakes'

type Account = { name: string, epoch: number, version: number, file?: { bytes: Bytes, epoch: number } }
/** `off`: somebody took the vault off this computer. `opening`: how many windows are asked to open one just now. */
type Computer = { name: string, disk: Kept, busy?: Window, windows: Window[], online: boolean, account: Account, skew: number, off?: boolean, opening: number }
type Window = { computer: Computer, vault: Device, running: number, erasing: Set<string>, dropping: number }
type Step = { window: Window, what: string, ready: () => boolean, run: () => Promise<void> }

class Away extends Error {}

const chances = vi.hoisted(() => ({ next: Math.random, passwords: new Map<string, string>() }))
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex')

vi.mock('../../src/vault/file', async (original) => ({
  ...(await original<typeof import('../../src/vault/file')>()),
  random: (length: number) => Uint8Array.from({ length }, () => Math.floor(chances.next() * 256)),
}))
// a fast step in place of the real one, which remembers the password that every lock was made with
vi.mock('@noble/hashes/argon2.js', async () => {
  const { createHash } = await import('node:crypto')
  return {
    argon2id: (password: Uint8Array, salt: Uint8Array) => {
      const lock = Buffer.from(salt).toString('hex')
      if (!chances.passwords.has(lock)) chances.passwords.set(lock, Buffer.from(password).toString())
      return createHash('sha256').update(password).update(salt).digest()
    },
  }
})
const passwordOf = (file: Bytes) => chances.passwords.get(read(file).header.password.salt)!

const contents = new Map<string, Items>()
const inside = async (file: Bytes) => {
  const print = hex(file.slice(-16))
  const items = contents.get(print) ?? (await open(file, passwordOf(file))).items
  contents.set(print, items)
  return items
}
const valuesIn = (items: Items) =>
  Object.entries(items).flatMap(([id, item]) => Object.entries(item).flatMap(([name, writes]) => left(writes).map((write) => ({ id, name, write, value: write[2] }))))

/** The same file on every computer, as somebody would take it out of another password manager. */
const FILE = { 'import 1': { name: 'Bank', password: 'from the file' }, 'import 2': { name: 'Mail', username: 'from the file' } }

const numbers = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
}

const live = async (seed: number) => {
  const next = (chances.next = numbers(seed))
  chances.passwords.clear()
  contents.clear()
  const chance = (odds: number) => next() < odds
  const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)]!
  const problems = new Set<string>()
  const story: string[] = []
  const say = (...words: unknown[]) => void story.push(`${now} ${words.join(' ')}`)
  const problem = (text: string) => {
    if (!problems.has(text)) say('PROBLEM', text)
    problems.add(text)
  }

  let now = 1_000_000
  let calm = false
  let acting: Computer | undefined
  vi.spyOn(Date, 'now').mockImplementation(() => now + (acting?.skew ?? 0))

  // ---- the world keeps its promises one at a time

  let steps: Step[] = []
  const later = <T>(window: Window, what: string, work: () => T | Promise<T>, ready = () => true) =>
    new Promise<T>((resolve, reject) => {
      steps.push({ window, what, ready, run: async () => void (await Promise.resolve().then(work).then(resolve, reject)) })
    })
  /** Until everybody waits for the world again. */
  const rest = async () => {
    do await new Promise((resolve) => setImmediate(resolve))
    while (steps.length < computers.flatMap(({ windows }) => windows).reduce((all, { running }) => all + running, 0))
  }
  const goOn = async () => {
    const ready = steps.filter((step) => step.ready())
    if (!ready.length) return false
    const step = pick(ready)
    steps = steps.filter((one) => one !== step)
    acting = step.window.computer
    say(acting.name, step.what)
    await step.run()
    await rest()
    return true
  }
  const begin = async (window: Window, what: string, work: () => Promise<unknown>) => {
    say(window.computer.name, '>', what)
    acting = window.computer
    window.running += 1
    const ended = work().catch((error) => {
      if (!(error instanceof Away || (error instanceof Refused && error.why === 'password'))) problem(`${what}: ${error.stack}`)
    })
    void ended.then(() => (window.running -= 1))
    await rest()
  }
  const drive = async (window: Window, what: string, work: () => Promise<unknown>) => {
    await begin(window, what, work)
    for (let count = 0; window.running; count += 1) if (count > 3000 || !(await goOn())) return problem(`${what} never ends`)
  }

  // ---- computers with one or two windows, and FKN with its accounts

  const computers: Computer[] = []
  const openWindow = (computer: Computer) => {
    const window = { computer, running: 0, erasing: new Set(), dropping: 0 } as unknown as Window
    const look = async () => {
      const { file } = computer.disk
      // whoever erases a login gives up what is in it here
      if (file && window.erasing.size) for (const { id, value } of valuesIn(await inside(file))) if (window.erasing.has(id)) excused.add(value)
      return computer.disk
    }
    const write = async (kept: Kept) => {
      const { file, passkey } = computer.disk
      if (file && kept.file) await replaced(file, kept.file)
      const [was, is] = [file, kept.file].map((one) => one && read(one).header.vault)
      const lost = passkey && !kept.passkey && was === is && !window.dropping
      if (lost || (kept.passkey && (await opensWith(kept.passkey)) !== is)) problem('a passkey does not open the vault any more')
      if (!file && kept.file && computer.off && !computer.opening) problem('a vault that was taken off a computer came back by itself')
      if (kept.file) computer.off = false
      else await loss('the vault was taken off this computer', () => Object.assign(computer, { off: !computer.opening, disk: {} }))
      computer.disk = kept
    }
    const store = { read: () => later(window, 'reads its disk', look), write: (kept: Kept) => later(window, 'writes its disk', () => write(kept)) }
    window.vault = startDevice(store, async (work) => {
      await later(window, 'takes its turn', () => void (computer.busy = window), () => !computer.busy)
      try {
        return await work()
      } finally {
        computer.busy = undefined
      }
    })
    computer.windows.push(window)
    return window
  }
  /** The name of the vault that a touch opens. */
  const opensWith = async (passkey: NonNullable<Kept['passkey']>) =>
    unlockKey(passkey.locked, await answerOf(passkey, passkey.question)).then(nameOf, () => 'none')
  const close = (window: Window) => {
    const { computer } = window
    steps = steps.filter((step) => step.window !== window)
    if (computer.busy === window) computer.busy = undefined
    computer.windows = computer.windows.filter((one) => one !== window)
    if (!computer.windows.length) computer.opening = 0
  }
  const restart = (computer: Computer) => {
    for (const window of computer.windows) close(window)
    return openWindow(computer)
  }

  let versions = 0
  let writes = 0
  const anna: Account = { name: 'Anna', epoch: 1, version: 0 }
  const ben: Account = { name: 'Ben', epoch: 1, version: 0 }
  const versionOf = ({ file, version, epoch }: Account) => (file ? `${version} ${epoch}` : null)
  const readable = ({ file, epoch }: Account) => (file?.epoch === epoch ? file.bytes : undefined)
  const old: Bytes[] = []

  /** FKN as one unseen page meets it: always the account it met first, or the one it was sent to. `meant` is a press on "Replace it". */
  const connect = (window: Window, met?: Account, meant = false): Fkn => {
    const reach = () => {
      const { online, account } = window.computer
      met ??= account
      if (!online || met !== account || (!calm && chance(0.01))) throw new Away()
      return account
    }
    return {
      look: () => later(window, 'looks at FKN', () => versionOf(reach())),
      read: () =>
        later(window, 'reads at FKN', () => {
          const account = reach()
          return account.file ? { version: versionOf(account)!, file: readable(account) } : null
        }),
      write: async (bytes, over) => {
        const stamp = await later(window, 'begins an upload', () => {
          const account = reach()
          if (versionOf(account) !== over) return 0
          return (account.version = versions += 1) // an upload that stops here has moved the version already
        })
        const landed = await later(window, 'ends its upload', async () => {
          const account = reach()
          if (!stamp || account.version !== stamp) return null
          await land(window.computer, account, bytes, meant)
          return versionOf(account)
        })
        await later(window, 'hears from FKN', reach)
        return landed
      },
    }
  }
  /** Values that may be gone: somebody who had them on their computer erased them or gave them up, or ten newer ones came. */
  const excused = new Set<unknown>()
  const replaced = async (before: Bytes, bytes: Bytes, meant = false) => {
    const [was, is] = [read(before).header, read(bytes).header]
    if (!meant && was.vault === is.vault && compare(was.password.stamp, is.password.stamp) > 0) problem('an older main password came back')
    const after = await inside(bytes)
    for (const { id, name, value, write } of valuesIn(await inside(before))) {
      const has = after[id]?.[name] ?? []
      if (has.some(([, , other]) => other === value)) continue
      const tenNewer = new Set(has.map(([at, by]) => `${at} ${by}`)).size === 10 && compare(write, has[9]!) < 0
      if (meant || tenNewer) excused.add(value)
      else if (!excused.has(value)) problem('a copy was replaced by one that lacks something of it')
    }
  }
  const land = async (computer: Computer, account: Account, bytes: Bytes, meant: boolean) => {
    if (account !== anna) problem('a vault was sent to somebody else')
    const before = readable(account)
    if (before) old.push(before)
    if (before) await replaced(before, bytes, meant)
    account.file = { bytes, epoch: account.epoch }
    account.version = versions += 1
    writes += 1
    say(computer.name, 'wrote', versionOf(account), 'for', account.name, 'under', passwordOf(bytes))
  }

  // ---- a person

  const backups: Bytes[] = []
  const typed: string[] = []
  const erased = new Set<string>()
  const passwords: string[] = [] // every main password there ever was. The person tries them all, the last one first

  const everywhere = async () => {
    const copies = [...computers.map(({ disk }) => disk.file), readable(anna)].flatMap((file) => file ?? [])
    return new Set((await Promise.all(copies.map(inside))).flatMap(valuesIn).map(({ value }) => value))
  }
  /** What no app can prevent, or asks about first. The values it takes away are not blamed on the rules. */
  const loss = async (cause: string, act: () => void) => {
    const before = await everywhere()
    act()
    const after = await everywhere()
    for (const value of before) if (!after.has(value)) excused.add(value)
    say('**', cause)
  }
  const newPassword = () => {
    passwords.push(`password ${passwords.length + 1}`)
    return passwords.at(-1)!
  }
  const edit = async (window: Window) => {
    const { computer, vault } = window
    if (chance(0.03)) return vault.add(FILE)
    const known = await vault.list()
    const login = known.length && chance(0.8) ? pick(known) : undefined
    if (login && chance(0.14)) {
      const { id, deleted } = login
      if (chance(0.7)) {
        await (deleted ? vault.restore(id) : vault.remove(id))
        return say(computer.name, deleted ? 'restored' : 'deleted', id)
      }
      erased.add(id)
      window.erasing.add(id)
      await vault.erase(id).finally(() => window.erasing.delete(id))
      return say(computer.name, 'erased', id)
    }
    const [id, name, value] = [login?.id ?? newId(), pick(['username', 'password', 'notes']), `value ${next()}`]
    await vault.set(id, { [name]: value })
    typed.push(value) // the app says "Saved" only now
    say(computer.name, 'saved', value, 'in', id, name)
  }

  /** The first sync is a button, and all later ones go by themselves. */
  const sync = async (window: Window) => {
    if ((await window.vault.status()).shared || window.computer.account === anna) await window.vault.sync(connect(window))
  }
  /** Nothing when it worked, else why it did not. */
  const attempt = async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch (error) {
      if (!(error instanceof Away || error instanceof Refused)) throw error
      return error instanceof Refused ? error.why : 'away'
    }
  }
  const opens = async ({ computer }: Window, work: () => Promise<unknown>) => {
    computer.opening += 1
    const why = await attempt(work)
    computer.opening = Math.max(0, computer.opening - 1)
    return why
  }

  const unlockWithTouch = async (window: Window) => {
    const { unlock } = await touch(window.vault)
    await later(window, 'waits for the finger', () => {})
    await unlock()
  }

  /** Somebody opens the app, unlocks it, and answers what it asks. `tired`: they replace another vault at FKN and do not put both together. */
  const visit = async (window: Window, tired = false) => {
    const { vault, computer: { account } } = window // the buttons have the account's name
    const fkn = connect(window, account)
    const begins = () => opens(window, () => vault.create(newPassword()))
    if (!(await vault.status()).vault) {
      let found = 'away'
      if (account === anna) await attempt(async () => (found = (await vault.sync(fkn)).state))
      if (found === 'empty' || (found === 'away' && chance(0.15))) await begins()
    }
    if (chance(0.5)) await attempt(() => unlockWithTouch(window))
    for (const password of passwords.toReversed()) {
      if ((await vault.status()).open) break
      let why = await attempt(() => vault.unlock(password))
      if (why && account === anna) why = await opens(window, () => vault.unlockFrom(fkn, password))
      if (why === 'damaged' && !(await vault.status()).vault) await begins()
    }
    if (account !== anna || !(await vault.status()).open) return

    const { state, version } = await vault.sync(fkn)
    if (state === 'empty' || state === 'damaged') await vault.sync(fkn, version)
    if (state === 'other' && tired) await vault.sync(connect(window, account, true), version)
    if (state === 'other' && !tired)
      for (const password of passwords.toReversed()) if (!(await attempt(async () => vault.join(fkn, password, (await vault.other(fkn, password)).version)))) break
    await vault.sync(fkn)
  }

  // ---- what happens

  let born = 0
  const newComputer = (more: Partial<Computer> = {}) => {
    const skew = chance(0.3) ? Math.floor((next() - 0.5) * 4000) : 0
    const computer: Computer = { name: `d${(born += 1)}`, disk: {}, windows: [], online: chance(0.8), account: anna, skew, opening: 0, ...more }
    computers.push(computer)
    openWindow(computer)
    return computer
  }
  const act = async (computer: Computer, what: string, work: (window: Window) => Promise<unknown>) => {
    const window = pick(computer.windows)
    if (window.running < 3) await begin(window, what, () => work(window))
  }
  const happens: [number, (computer: Computer) => unknown][] = [
    [38, (computer) => act(computer, 'edits or is visited', async (window) => ((await window.vault.status()).open ? edit(window).then(() => sync(window)) : visit(window)))],
    [14, (computer) => act(computer, 'is visited', (window) => visit(window, chance(0.05)))],
    [8, (computer) => act(computer, 'syncs', async (window) => (await window.vault.status()).shared && sync(window))],
    [2.5, (computer) => act(computer, 'changes the password', async (window) => {
      if (!(await window.vault.status()).open) return
      await window.vault.changePassword(newPassword())
      await sync(window)
    })],
    [3, (computer) => act(computer, 'switches the passkey on or off', async (window) => {
      const { open, passkey } = await window.vault.status()
      if (!passkey || chance(0.7)) return open && makePasskey(window.vault)
      window.dropping += 1
      await window.vault.dropPasskey().finally(() => (window.dropping -= 1))
    })],
    [1, ({ disk }) => disk.file && backups.push(disk.file)],
    [1.5, (computer) => act(computer, 'opens a backup', async (window) => {
      const { vault: some, open } = await window.vault.status()
      const backup = pick(backups)
      if (backup && open) await window.vault.bringBack(backup, passwordOf(backup))
      if (backup && !some) await opens(window, () => window.vault.startFrom(backup, passwordOf(backup)))
    })],
    [1.5, (computer) => act(computer, 'takes the vault off', async ({ vault }) => (await vault.status()).vault && vault.forget())],
    [4, restart],
    [3, (computer) => (computer.windows.length < 2 ? openWindow(computer) : close(pick(computer.windows)))],
    [2, (computer) => pick(computer.windows).vault.lock()],
    [5, (computer) => (computer.online = !computer.online)],
    [1.5, (computer) => {
      computer.account = ben
      return act(computer, 'meets Ben', sync)
    }],
    [4, (computer) => (computer.account = anna)],
    [0.4, () => loss('the FKN key was reset', () => (anna.epoch += 1))],
    [0.2, () => loss('the file was deleted at FKN', () => (anna.file = undefined))],
    [0.3, () => old.length && loss('an old copy was put back at FKN', () => Object.assign(anna, { file: { bytes: pick(old), epoch: anna.epoch }, version: (versions += 1) }))],
    [0.5, (computer) => computers.length > 1 && loss('a device died', () => {
      for (const window of computer.windows) close(window)
      computers.splice(computers.indexOf(computer), 1)
    })],
    [0.7, (computer) => loss('the browser emptied its storage', () => (computer.disk = {}))],
    [0.6, () => computers.length < 5 && newComputer()],
    [0.4, ({ disk, account }) => computers.length < 5 && newComputer({ disk, account })], // a copied browser profile
  ]
  const total = happens.reduce((sum, [weight]) => sum + weight, 0)

  if (chance(0.5)) {
    const disk: { kept: Kept } = { kept: {} }
    const theirs = startDevice({ read: async () => disk.kept, write: async (kept) => void (disk.kept = kept) }, (work) => work())
    await theirs.create('ben')
    await theirs.set('ben', { username: 'ben' })
    ben.file = { bytes: disk.kept.file!, epoch: 1 }
  }
  const bens = ben.file?.bytes
  for (let count = 1 + Math.floor(next() * 3); count > 0; count -= 1) newComputer()
  for (let count = 300 + Math.floor(next() * 900); count > 0; count -= 1) {
    now += Math.floor(next() * 12)
    if (chance(0.9) && (await goOn())) continue
    let rolled = next() * total
    await happens.find(([weight]) => (rolled -= weight) < 0)![1](pick(computers))
    await rest()
  }

  // ---- then it gets calm: everybody is online and signed in, and the person goes round until nothing asks any more

  say('---- calm')
  calm = true
  for (const computer of computers) Object.assign(computer, { online: true, account: anna })
  let before = writes
  for (let round = 0; round < 5; round += 1) {
    before = writes
    for (const computer of computers) {
      const window = restart(computer)
      await drive(window, 'is visited', () => visit(window))
    }
  }
  if (writes > before) problem('devices write over each other for ever')
  if (ben.file?.bytes !== bens) problem('somebody else\'s vault was changed')
  for (const { disk } of computers) {
    if (!disk.file) problem('a device never gets the vault')
    else if (!anna.file || Buffer.compare(disk.file, anna.file.bytes)) problem('a device and FKN ended up different')
  }
  for (const computer of computers) {
    if (!computer.disk.passkey) continue
    const window = restart(computer)
    await drive(window, 'is opened with the passkey', () => unlockWithTouch(window))
    await drive(window, 'is looked at', async () => (await window.vault.status()).open || problem('a passkey does not open the vault'))
  }
  const all = await everywhere()
  for (const value of typed) if (!all.has(value) && !excused.has(value)) problem('something typed is nowhere')
  for (const [id, item] of Object.entries(anna.file ? await inside(anna.file.bytes) : {}))
    for (const writes of Object.values(item)) {
      const [newest, ...others] = left(writes)
      const covers = newest?.[2] === 'from the file' && others.some(([, , value]) => typed.includes(String(value)))
      if (covers && writes.length < 10 && !erased.has(id)) problem('a value from a file shows, and one that was typed does not')
    }
  return { problems, story }
}

test('nothing typed gets lost and nobody is locked out', { timeout: 3_600_000 }, async () => {
  const [lives, from] = [Number(process.env.LIVES ?? 300), Number(process.env.FROM ?? 1)]
  const found: Record<string, number[]> = {}
  await mkdir('test-results', { recursive: true })
  for (let seed = from; seed < from + lives; seed += 1) {
    const { problems, story } = await live(seed)
    if (problems.size || lives === 1) await writeFile(`test-results/life-${seed}.txt`, story.join('\n'))
    for (const problem of problems) (found[problem] ??= []).push(seed)
  }
  expect(found).toEqual({})
})
