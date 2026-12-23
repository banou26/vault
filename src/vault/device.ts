import { type Bytes, changePassword, create, lockKey, mergeCopies, nameOf, open, random, read, Refused, same, save, unlockKey, type Vault } from './file'
import { equal, erase, type Fields, type Item, type Items, left, merge, set, shown } from './items'

/** A passkey that opens the vault on this device, and what to ask it. To the same question it always gives the same 32 secret bytes. */
export type Passkey = { id: Bytes, transports: AuthenticatorTransport[], question: Bytes }

/**
 * All that a device keeps, always written as a whole: its copy of the vault, and which version at FKN is inside it. `end` is how the file of that version
 * ended. Ours ends otherwise as long as something waits here. `locked` is the vault's key under the answer of the passkey.
 */
export type Kept = { file?: Bytes, seen?: { version: string, end: string }, passkey?: Passkey & { locked: Bytes } }
/** Gives back exactly what was written, or throws. */
export type Store = { read: () => Promise<Kept>, write: (kept: Kept) => Promise<void> }
/** Runs one piece of work at a time among all windows of the device. */
export type Alone = <T>(work: () => Promise<T>) => Promise<T>

/**
 * The one file of an FKN account. A `version` tells what is there from what was there before. It has to change with the account's key as well: after a
 * reset the same file is there, and nobody can open it.
 */
export type Fkn = {
  look: () => Promise<string | null>
  /** `file` is missing when FKN cannot give it any more: it was lost, or locked with a key from before a reset. Any other failure throws. */
  read: () => Promise<{ version: string, file?: Bytes } | null>
  /** Lands only over the version `over`, and answers `null` when another device was quicker. */
  write: (file: Bytes, over: string | null) => Promise<string | null>
}

/**
 * What a sync came to, and which version it met. `locked`: there is a newer copy, and the vault has to be open to take it in. `busy`: others were
 * quicker, five times. The rest waits for the person, and nothing was written: `empty` is an account without a vault, `other` one with another vault,
 * `newer` a file by a newer version of the app, `damaged` one that does not open.
 */
export type Synced = { state: 'done' | 'locked' | 'busy' | 'empty' | 'other' | 'newer' | 'damaged', version: string | null }

/** The tag of AES-GCM, which no two files share. */
const end = (file: Bytes) => file.slice(-16).toHex()

/** One window's vault. All windows of a device share the store. `changed` runs after every change that is on the disk, and nobody waits for it. */
export const startDevice = (store: Store, alone: Alone, changed = async () => {}) => {
  // a name of its own for every change: one that is kept would come twice after a browser profile was copied, or a backup opened again
  const by = () => random(4).toHex()
  const seconds = () => Math.floor(Date.now() / 1000)
  let key: Bytes | undefined

  /** The key, if it opens that file. Another window may have gone on with another vault, and then this one is locked. */
  const keyOf = async (file?: Bytes, own = key) => (file && own && (await nameOf(own)) === read(file).header.vault ? own : undefined)
  const opened = async ({ file }: Kept) => {
    const own = await keyOf(file)
    if (!file || !own) throw new Refused('password')
    return open(file, own)
  }
  /** On the disk once it answers. */
  const change = async (work: (vault: Vault) => Vault | Promise<Vault>) => {
    await alone(async () => {
      const kept = await store.read()
      const before = await opened(kept)
      const after = await work(before)
      if (!same(before, after)) await store.write({ ...kept, file: await save(after) })
    })
    changed().catch(() => {})
  }
  const edit = (work: (items: Items) => Items) => change((vault) => ({ ...vault, items: work(vault.items) }))

  const begin = (vault: Vault, file: Bytes) =>
    alone(async () => {
      if ((await store.read()).file) throw new Refused('other')
      await store.write({ file })
      key = vault.key
    })

  /**
   * Takes in a copy from FKN. `own` opens the vault that is on this device, and nothing happens once that one was taken off or exchanged. Without it there
   * is none yet, or another copy of theirs. Whoever learns nothing from ours keeps those bytes, or two devices could write over each other for ever.
   */
  const take = (theirs: Vault, bytes: Bytes, version: string, own?: Bytes) =>
    alone(async () => {
      const { file, passkey } = await store.read()
      if (own && !(await keyOf(file, own))) return undefined
      const both = file ? mergeCopies(await open(file, own ?? theirs.key), theirs) : theirs
      // the passkey has the key of the vault that was here
      const stays = (await keyOf(file, theirs.key)) && passkey
      await store.write({ file: same(both, theirs) ? bytes : await save(both), seen: { version, end: end(bytes) }, passkey: stays })
      return both
    })

  /**
   * Brings this device's copy and the one at FKN together. A locked device only sends. `over` is the version that the person wants this vault to take the
   * place of, once they were asked about an `empty` account, an `other` vault or a `damaged` file.
   */
  const sync = async (fkn: Fkn, over?: string | null): Promise<Synced> => {
    let version: string | null = null
    for (let round = 0; round < 5; round += 1) {
      version = await fkn.look()
      if (version === null && over !== null) return { state: 'empty', version }
      const before = await store.read()
      if (version !== null && version !== over && version !== before.seen?.version) {
        const own = await keyOf(before.file)
        if (!own) return { state: 'locked', version }
        const there = await fkn.read()
        if (there?.version !== version) continue
        let theirs: Vault
        try {
          if (!there.file) throw new Refused('damaged')
          theirs = await open(there.file, own)
        } catch (error) {
          if (error instanceof Refused && error.why !== 'password') return { state: error.why, version }
          throw error
        }
        if (!(await take(theirs, there.file, version, own))) continue // the next round says why
      }
      const { file, seen } = await store.read()
      if (!file || (seen?.version === version && seen?.end === end(file))) return { state: 'done', version }
      if (version !== over && version !== seen?.version) continue // another window went on with a copy that this version is not in
      const landed = await fkn.write(file, version)
      if (!landed) continue
      const sent = await alone(async () => {
        const kept = await store.read()
        // after an edit, or with another copy here by now, the next round looks once more
        if (!kept.file || end(kept.file) !== end(file)) return false
        await store.write({ ...kept, seen: { version: landed, end: end(file) } })
        return true
      })
      if (sent) return { state: 'done', version: landed }
    }
    return { state: 'busy', version }
  }

  const there = async (fkn: Fkn, password: string) => {
    const found = await fkn.read()
    if (!found?.file) throw new Refused(found ? 'damaged' : 'empty')
    return { file: found.file, version: found.version, vault: await open(found.file, password) }
  }
  const goOnWith = async ({ file, version, vault }: Awaited<ReturnType<typeof there>>, own?: Bytes) => {
    const both = await take(vault, file, version, own)
    // the copy at FKN still opens with the main password before, until the new one gets there
    if (!equal(both?.header, vault.header)) throw new Refused('password', both?.header.password.stamp[0])
    key = vault.key
  }

  /** It is gone when nothing is left of it. */
  const isThere = (item: Item = {}) => Object.entries(item).some(([name, writes]) => name !== 'deleted' && left(writes).length)
  /** An item with a `kind` is no login. */
  const logins = (items: Items) =>
    Object.entries(items).flatMap(([id, item]) => {
      const { deleted = false, ...fields } = shown(item)
      return isThere(item) && !item.kind ? [{ id, deleted: deleted === true, fields }] : []
    })

  return {
    sync,
    status: async () => {
      const { file, seen, passkey } = await store.read()
      return {
        vault: !!file,
        open: !!(await keyOf(file)),
        shared: !!seen,
        unsent: !!file && seen?.end !== end(file),
        passkey: passkey && { id: passkey.id, transports: passkey.transports, question: passkey.question },
      }
    },

    create: async (password: string) => {
      const vault = await create(password, by())
      await begin(vault, await save(vault))
    },
    /** Starts from a backup, on a device without a vault. */
    startFrom: async (backup: Bytes, password: string) => begin(await open(backup, password), backup),
    unlock: async (secret: string | Bytes) => {
      const { file } = await store.read()
      if (!file) throw new Refused('password')
      key = (await open(file, secret)).key
    },
    /** Unlocks with the copy at FKN: on a new device, and when the main password was changed on another one. */
    unlockFrom: async (fkn: Fkn, password: string) => goOnWith(await there(fkn, password)),
    lock: (): void => void (key = undefined),
    /** Unlocks this vault for good, whatever the main password is by then. */
    key: () => key,
    changePassword: (password: string) => change((vault) => changePassword(vault, password, by())),

    /** From now on this passkey opens the vault here, too. `answer` is what it says to its question. */
    keepPasskey: ({ answer, ...passkey }: Passkey & { answer: Bytes }) =>
      alone(async () => {
        const kept = await store.read()
        const own = await keyOf(kept.file)
        if (!own) throw new Refused('password')
        await store.write({ ...kept, passkey: { ...passkey, locked: await lockKey(own, answer) } })
      }),
    dropPasskey: () =>
      alone(async () => {
        const { passkey: _, ...kept } = await store.read()
        await store.write(kept)
      }),
    /** Unlocks with the passkey's answer. The `next` question takes the place of that one, so that no later answer opens an old copy of this disk. */
    unlockWith: (answer: Bytes, next: { question: Bytes, answer: Bytes }) =>
      alone(async () => {
        const { passkey, ...kept } = await store.read()
        if (!passkey) throw new Refused('password')
        const own = await unlockKey(passkey.locked, answer)
        await store.write({ ...kept, passkey: { ...passkey, question: next.question, locked: await lockKey(own, next.answer) } })
        key = own
      }),

    /** What is in another vault at FKN. Whoever made it can read all that is added to it, so a person looks before they join. */
    other: async (fkn: Fkn, password: string) => {
      const { version, vault } = await there(fkn, password)
      return { version, logins: logins(vault.items) }
    },
    /** Goes on with that `version` of the other vault, and adds this device's logins to it. */
    join: async (fkn: Fkn, password: string, version: string) => {
      const own = key
      const found = await there(fkn, password)
      if (!own) throw new Refused('password')
      if (found.version !== version) throw new Refused('other')
      await goOnWith(found, own)
    },
    /** Takes the vault off this device. */
    forget: () =>
      alone(async () => {
        await store.write({})
        key = undefined
      }),

    list: async () => logins((await opened(await store.read())).items),
    /** What the fields of a login held before, the newest first, also those that were taken away. */
    earlier: async (id: string) => {
      const { deleted: _, ...item } = (await opened(await store.read())).items[id] ?? {}
      const before = Object.entries(item).flatMap(([field, all]) => {
        const writes = left(all)
        const others = writes.filter(([, , value], at) => at && value !== null && !equal(value, writes[at - 1]![2]))
        return others.map(([at, , value]) => ({ field, value, at: at < 1e11 ? at * 1000 : at }))
      })
      return before.sort((one, other) => other.at - one.at)
    },
    /**
     * `fields` are those that the person changed: a whole form would turn back what came in from another device meanwhile. The caller makes the id of a new
     * login when its form opens, so that saving it once more after a lost answer makes no second one. A deleted login comes back.
     */
    set: (id: string, fields: Fields) => edit((items) => set(items, { [id]: { ...fields, deleted: null } }, by())),
    remove: (id: string) => edit((items) => set(items, { [id]: { deleted: true } }, by())),
    restore: (id: string) => edit((items) => set(items, { [id]: { deleted: null } }, by())),
    erase: (id: string) => edit((items) => erase(items, id)),
    /**
     * Only writes values that a field never had, so that importing one file again changes nothing. A login that is there gets no more websites from a file:
     * somebody else can have made it, and its password would be filled in on theirs.
     */
    add: (many: Record<string, Fields>) =>
      edit((items) => {
        const isFresh = (id: string, name: string, value: unknown) =>
          !left(items[id]?.[name]).some(([, , before]) => equal(before, value)) && !(name.startsWith('site ') && isThere(items[id]))
        const fresh = Object.entries(many).map(([id, fields]) => [id, Object.fromEntries(Object.entries(fields).filter(([name, value]) => isFresh(id, name, value)))])
        return set(items, Object.fromEntries(fresh), by(), seconds())
      }),

    /** The locked file itself. */
    backup: async () => (await store.read()).file,
    /** Shows again what a backup shows and this vault does not, and overwrites nothing. A backup of another vault needs its password. */
    bringBack: (backup: Bytes, password?: string) =>
      change(async (vault) => {
        const { items } = await open(backup, password ?? vault.key)
        const both = merge(vault.items, items)
        const back = Object.entries(items).flatMap(([id, item]) => {
          const { deleted, ...fields } = shown(item)
          const erased = Object.entries(fields).filter(([name]) => !left(both[id]![name]).length)
          return deleted ? [] : [[id, { ...Object.fromEntries(erased), deleted: null }]]
        })
        return { ...vault, items: set(both, Object.fromEntries(back), by(), seconds()) }
      }),
  }
}

export type Device = ReturnType<typeof startDevice>
