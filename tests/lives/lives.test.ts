// Random lives of one vault on several devices: the real code in a made-up world of disks, crashes, accounts and people.
//
//   LIVES=20000 FROM=1 npm run test:lives     so many lives, from this seed on
//
// A life with a problem leaves its steps in test-results/life-<seed>.txt, and so does one that runs alone.
//
// Whatever leaves a window is a promise that the world keeps when it likes. So another window, another device, a change of account or a crash can
// come between any two steps: an upload stops halfway, an answer gets lost. People type only a password they could know.
import { mkdir, writeFile } from 'node:fs/promises'

import { expect, test, vi } from 'vitest'

import { type Device, type Fkn, type Kept, startDevice, type Synced } from '../../src/vault/device'
import { type Bytes, open, read, Refused } from '../../src/vault/file'
import { compare, isGone, type Items } from '../../src/vault/items'

type Account = { owner: string, epoch: number, version: number, file?: { bytes: Bytes, epoch: number } }
type Computer = { name: string, disk: Kept, busy?: Window, windows: Window[], online: boolean, account: Account, skew: number, right?: string }
type Window = { computer: Computer, vault: Device, running: number }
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
  Object.entries(items).flatMap(([id, { fields }]) =>
    Object.entries(fields).flatMap(([name, writes]) => writes.map(([value, stamp]) => ({ id, name, value, stamp }))),
  )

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
    const window = { computer, running: 0 } as unknown as Window
    const store = {
      read: () => later(window, 'reads its disk', () => computer.disk),
      write: (kept: Kept) =>
        later(window, 'writes its disk', async () => {
          if (computer.disk.file && kept.file) await replaced(computer.disk.file, kept.file)
          computer.disk = kept
        }),
    }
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
  const close = (window: Window) => {
    const { computer } = window
    steps = steps.filter((step) => step.window !== window)
    if (computer.busy === window) computer.busy = undefined
    computer.windows = computer.windows.filter((one) => one !== window)
  }
  const restart = (computer: Computer) => {
    for (const window of computer.windows) close(window)
    return openWindow(computer)
  }

  let versions = 0
  let writes = 0
  const account = (owner: string): Account => ({ owner, epoch: 1, version: 0 })
  const [main, spare, ben] = [account('anna'), account('anna'), account('ben')]
  const versionOf = ({ file, version, epoch }: Account) => (file ? `${version} ${epoch}` : null)
  const readable = ({ file, epoch }: Account) => (file?.epoch === epoch ? file.bytes : undefined)
  const old: Bytes[] = []

  /** FKN as one unseen page meets it: always the account it met first, or the one it was sent to. */
  const connect = (window: Window, met?: Account): Fkn => {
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
          await land(window.computer, account, bytes)
          return versionOf(account)
        })
        await later(window, 'hears from FKN', reach)
        return landed
      },
    }
  }
  const excused = new Set<unknown>()
  /** Only what somebody erased, or what has ten newer values, may go when a copy takes the place of another one. */
  const replaced = async (before: Bytes, bytes: Bytes, meant = false) => {
    const [was, is] = [read(before).header, read(bytes).header]
    if (!meant && was.vault === is.vault && compare(was.password.stamp, is.password.stamp) > 0) problem('an older main password came back')
    const after = await inside(bytes)
    for (const { id, name, value, stamp } of valuesIn(await inside(before))) {
      const { fields: { [name]: has = [] } = {}, erased } = after[id] ?? {}
      if (has.some(([other]) => other === value)) continue
      const old = (has.length === 10 && compare(stamp, has[9]![1]) < 0) || (erased?.[name] && compare(stamp, erased[name]) <= 0)
      if (meant || old) excused.add(value)
      else if (!excused.has(value)) problem('a copy was replaced by one that lacks something of it')
    }
  }
  let replaces: Computer | undefined
  const land = async (computer: Computer, account: Account, bytes: Bytes) => {
    if (account.owner !== 'anna') problem('a vault was sent to somebody else')
    const before = readable(account)
    if (before) old.push(before)
    if (before) await replaced(before, bytes, replaces === computer)
    account.file = { bytes, epoch: account.epoch }
    account.version = versions += 1
    writes += 1
    say(computer.name, 'wrote', versionOf(account), 'for', account.owner, 'under', passwordOf(bytes))
  }

  // ---- a person

  const backups: Bytes[] = []
  const typed: string[] = []
  const removed: { id: string, saw: unknown[] }[] = []
  const sets: string[] = [] // the main passwords in the order they came to count. The last one is known by heart
  const tried = new Set<string>() // typed for a new vault or a change, with no answer yet
  const ever = new Set<string>()

  const copies = () => [...computers.flatMap(({ disk }) => disk.file ?? []), ...[main, spare].flatMap((account) => readable(account) ?? [])]
  const everywhere = async () => new Set((await Promise.all(copies().map(inside))).flatMap(valuesIn).map(({ value }) => value))
  /** A password whose every copy is gone is not thought of any more. */
  const think = () => {
    const used = new Set(copies().map(passwordOf))
    while (sets.length > 1 && !used.has(sets.at(-1)!)) sets.pop()
  }
  const guesses = ({ right }: Computer, all = false) => [...new Set([sets.at(-1), ...tried, right, ...(all ? ever : [])])].flatMap((guess) => guess ?? [])
  const knows = (computer: Computer, password: string) => {
    computer.right = password
    if (tried.delete(password)) sets.push(password)
  }
  const setPassword = async ({ computer }: Window, work: (password: string) => Promise<void>) => {
    const password = `password ${ever.size + 1}`
    ever.add(password)
    tried.add(password)
    await work(password)
    knows(computer, password)
    say(computer.name, 'has now', password)
  }
  const edit = async ({ computer, vault }: Window) => {
    const known = await vault.list()
    const login = known.length && chance(0.8) ? pick(known) : undefined
    if (login && !login.deleted && chance(0.14)) {
      const { id } = login
      const act = { id, saw: Object.values(login.fields) }
      removed.push(act)
      await (chance(0.3) ? vault.erase(id) : vault.remove(id))
      const item = (await inside(computer.disk.file!))[id]
      act.saw.push(...Object.values(item?.fields ?? {}).map(([newest]) => newest![0]))
      return say(computer.name, 'removed', id)
    }
    const [name, value] = [pick(['username', 'password', 'notes']), `value ${next()}`]
    const id = await vault.set(login?.id ?? null, { [name]: value })
    typed.push(value) // the app says "Saved" only now
    say(computer.name, 'saved', value, 'in', id, name)
  }

  const mine = ({ account }: Computer) => account.owner === 'anna'
  /** The first sync is a button, and all later ones go by themselves. */
  const sync = async (window: Window): Promise<Synced | undefined> => {
    if ((await window.vault.status()).shared || mine(window.computer)) return window.vault.sync(connect(window))
  }
  const attempt = async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch (error) {
      if (!(error instanceof Away || error instanceof Refused)) throw error
      return error instanceof Refused ? error.why : 'away'
    }
    return 'worked'
  }

  /** Somebody opens the app, unlocks it, and answers what it asks. */
  const visit = async (window: Window, { all = false, tired = false } = {}) => {
    const { computer, vault } = window
    const { account } = computer // the buttons have its name
    const begins = () => attempt(() => setPassword(window, (password) => vault.create(password)))
    if (!(await vault.status()).vault) {
      let found: Synced['state'] | undefined
      if (mine(computer)) await attempt(async () => (found = (await vault.sync(connect(window, account))).state))
      if (found === 'empty' || (!found && chance(0.15))) await begins()
    }
    for (const password of guesses(computer, all)) {
      if ((await vault.status()).open) break
      let answer = await attempt(() => vault.unlock(password))
      if (answer !== 'worked' && mine(computer)) answer = await attempt(() => vault.unlockFrom(connect(window, account), password))
      if (answer === 'worked') {
        say(computer.name, 'opened with', password)
        knows(computer, password)
      }
      if (answer === 'damaged' && !(await vault.status()).vault) await begins()
    }
    if (!(await vault.status()).open) return

    const found = await sync(window)
    if (account.owner !== 'anna' || !found) return
    if (found.state === 'empty' || found.state === 'damaged') await vault.sync(connect(window, account), found.version)
    if (found.state === 'other') {
      let joined = false
      for (const password of guesses(computer, all)) {
        const joins = () => connect(window, account)
        if (!joined && (joined = (await attempt(async () => vault.join(joins(), password, (await vault.other(joins(), password)).version))) === 'worked')) {
          say(computer.name, 'joined with', password)
          computer.right = password
          sets.push(password)
        }
      }
      if (!joined && tired) {
        say(computer.name, 'replaces the vault at FKN')
        replaces = computer
        await vault.sync(connect(window, account), found.version)
        replaces = undefined
      }
    }
    await sync(window)
  }
  const benTries = async (window: Window) => {
    if (!window.computer.disk.file) return
    await attempt(() => window.vault.unlockFrom(connect(window), 'ben'))
    const { file } = window.computer.disk
    if (file && valuesIn(await inside(file)).some(({ value }) => value === 'ben')) problem('somebody else\'s logins came into the vault')
  }

  // ---- what happens

  let born = 0
  const newComputer = (more: Partial<Computer> = {}) => {
    const skew = chance(0.3) ? Math.floor((next() - 0.5) * 4000) : 0
    const computer: Computer = { name: `d${(born += 1)}`, disk: {}, windows: [], online: chance(0.8), account: main, skew, ...more }
    computers.push(computer)
    openWindow(computer)
    return computer
  }
  /** What no app can prevent. The values it takes away are not blamed on the rules. */
  const loss = async (cause: string, act: () => void) => {
    const before = await everywhere()
    act()
    const after = await everywhere()
    for (const value of before) if (!after.has(value)) excused.add(value)
    think()
    say('**', cause)
  }
  const act = async (computer: Computer, what: string, work: (window: Window) => Promise<unknown>) => {
    const window = pick(computer.windows)
    if (window.running < 3) await begin(window, what, () => work(window))
  }
  const happens: [number, (computer: Computer) => unknown][] = [
    [38, (computer) => act(computer, 'edits or is visited', async (window) => ((await window.vault.status()).open ? edit(window).then(() => sync(window)) : visit(window)))],
    [14, (computer) => act(computer, 'is visited', (window) => visit(window, { all: chance(0.2), tired: chance(0.05) }))],
    [8, (computer) => act(computer, 'syncs', async (window) => (await window.vault.status()).shared && sync(window))],
    [2.5, (computer) => act(computer, 'changes the password', async (window) => {
      if (!(await window.vault.status()).open) return
      await setPassword(window, (password) => window.vault.changePassword(password))
      await sync(window)
    })],
    [1, ({ disk }) => disk.file && backups.push(disk.file)],
    [1, (computer) => act(computer, 'opens a backup', async ({ vault }) => {
      const { vault: some, open } = await vault.status()
      const backup = pick(backups)
      if (backup && open) await vault.bringBack(backup, passwordOf(backup))
      if (backup && !some) await attempt(() => vault.startFrom(backup, passwordOf(backup)))
    })],
    [4, restart],
    [3, (computer) => (computer.windows.length < 2 ? openWindow(computer) : close(pick(computer.windows)))],
    [2, (computer) => pick(computer.windows).vault.lock()],
    [5, (computer) => (computer.online = !computer.online)],
    [1.5, (computer) => {
      computer.account = ben
      return act(computer, 'meets Ben', (window) => sync(window).then(() => benTries(window)))
    }],
    [4, (computer) => (computer.account = main)],
    [0.3, (computer) => (computer.account = spare)],
    [0.4, () => loss('the FKN key was reset', () => (main.epoch += 1))],
    [0.2, () => loss('the file was deleted at FKN', () => (main.file = undefined))],
    [0.3, () => old.length && loss('an old copy was put back at FKN', () => Object.assign(main, { file: { bytes: pick(old), epoch: main.epoch }, version: (versions += 1) }))],
    [0.5, (computer) => computers.length > 1 && loss('a device died', () => {
      for (const window of computer.windows) close(window)
      computers.splice(computers.indexOf(computer), 1)
    })],
    [0.5, (computer) => loss('the browser emptied its storage', () => {
      restart(computer)
      computer.disk = {}
    })],
    [0.6, () => computers.length < 5 && newComputer()],
    [0.4, ({ disk, right, account }) => computers.length < 5 && newComputer({ disk, right, account })], // a copied browser profile
  ]
  const total = happens.reduce((sum, [weight]) => sum + weight, 0)

  if (chance(0.5)) {
    const disk: { kept: Kept } = { kept: {} }
    const theirs = startDevice({ read: async () => disk.kept, write: async (kept) => void (disk.kept = kept) }, (work) => work())
    await theirs.create('ben')
    await theirs.set(null, { username: 'ben' })
    ben.file = { bytes: disk.kept.file!, epoch: 1 }
  }
  const bens = ben.file?.bytes
  for (let count = 1 + Math.floor(next() * 3); count > 0; count -= 1) newComputer()
  for (let count = 300 + Math.floor(next() * 900); count > 0; count -= 1) {
    now += Math.floor(next() * 12)
    if (chance(0.9) && (await goOn())) continue
    let left = next() * total
    await happens.find(([weight]) => (left -= weight) < 0)![1](pick(computers))
    await rest()
  }

  // ---- then it gets calm: everybody is online and signed in, and the person goes round until nothing asks any more

  say('---- calm')
  calm = true
  think()
  const round = async (how = {}) => {
    for (const computer of computers) {
      const window = restart(computer)
      await drive(window, 'is visited', () => visit(window, how))
    }
  }
  for (const computer of computers) Object.assign(computer, { online: true, account: spare })
  if (spare.file) await round({ all: true, tired: true })
  for (const computer of computers) computer.account = main
  for (let count = 0; count < 5; count += 1) await round({ all: true, tired: count > 1 })
  const before = writes
  await round()
  const settled = () => {
    for (const { disk } of computers) {
      if (!disk.file) problem('a device never gets the vault')
      else if (!main.file || Buffer.compare(disk.file, main.file.bytes)) problem('a device and FKN ended up different')
    }
  }
  settled()
  if (writes > before) problem('devices write over each other for ever')
  if (ben.file?.bytes !== bens) problem('somebody else\'s vault was changed')
  if (!main.file) return { problems, story }
  const items = await inside(main.file.bytes)
  const all = await everywhere()
  for (const value of typed) if (!all.has(value) && !excused.has(value)) problem('something typed is nowhere')
  for (const [id, item] of Object.entries(items)) {
    const unseen = Object.values(item.fields).filter(([newest]) => newest![0] !== null && !removed.some((act) => act.id === id && act.saw.includes(newest![0])))
    if (isGone(item) && unseen.length) problem('a login is hidden, though nobody who deleted it saw what it holds')
  }

  // ---- months later one device was away with an edit, and the password changed twice elsewhere. The FKN key is reset. Then a new device comes

  if (problems.size) return { problems, story }
  say('---- months later')
  sets.push(passwordOf(main.file.bytes)) // typed so often by now
  const [gone, near = newComputer({ online: true })] = computers as [Computer, Computer?]
  await round()
  gone.online = false
  for (const count = typed.length; typed.length === count;) await drive(gone.windows[0]!, 'edits', () => edit(gone.windows[0]!))
  for (let count = 0; count < 2; count += 1) {
    const window = near.windows[0]!
    await drive(window, 'changes the password', () => setPassword(window, (password) => window.vault.changePassword(password)).then(() => sync(window)))
  }
  gone.online = true
  gone.right = undefined
  await round()
  await round()
  settled()
  if (!valuesIn(await inside(main.file.bytes)).some(({ value }) => value === typed.at(-1))) problem('what was typed on a device that was away is nowhere')
  main.epoch += 1
  await round()
  newComputer({ online: true })
  await round()
  settled()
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
