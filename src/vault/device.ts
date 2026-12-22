import { type Bytes, changePassword, create, mergeCopies, nameOf, open, random, read, Refused, same, save, toHex, type Vault } from './file'
import { equal, erase, type Fields, isGone, type Items, merge, remove, restore, set, shown } from './items'

/** All that a device keeps, always written as a whole: its copy of the vault, and which version at FKN is inside it, with how that file ended. */
export type Kept = { file?: Bytes, seen?: { version: string, end: string } }
/** Gives back exactly what was written, or throws. */
export type Store = { read: () => Promise<Kept>, write: (kept: Kept) => Promise<void> }
/** Runs one piece of work at a time among all windows of the device. */
export type Alone = <T>(work: () => Promise<T>) => Promise<T>

/** The one file of an FKN account. A `version` tells what is there from what was there before. */
export type Fkn = {
  look: () => Promise<string | null>
  /** `file` is missing when the account's key was reset, and FKN cannot open it with the new one. Any other failure throws. */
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
const end = (file: Bytes) => toHex(file.slice(-16))

/** One window's vault. All windows of a device share the store. `changed` runs after every change that is on the disk, and nobody waits for it. */
export const startDevice = (store: Store, alone: Alone, changed = async () => {}) => {
  // a name of its own for every change: one that is kept would come twice after a browser profile was copied, or a backup opened again
  const by = () => toHex(random(4))
  let key: Bytes | undefined

  /** Another window may have gone on with another vault, and then this one is locked. */
  const keyOf = async (file?: Bytes) => (file && key && (await nameOf(key)) === read(file).header.vault ? key : undefined)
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

  /** Takes in a copy from FKN. Whoever learns nothing from ours keeps those bytes, or two devices could write over each other for ever. */
  const take = (theirs: Vault, bytes: Bytes, version: string, own = theirs.key) =>
    alone(async () => {
      const { file } = await store.read()
      const both = file ? mergeCopies(await open(file, own), theirs) : theirs
      await store.write({ file: same(both, theirs) ? bytes : await save(both), seen: { version, end: end(bytes) } })
      return both
    })

  /**
   * Brings this device's copy and the one at FKN together. A locked device only sends. `replace` is the version that the person wants this vault to take
   * the place of, once they were asked about an `empty` account, an `other` vault or a `damaged` file.
   */
  const sync = async (fkn: Fkn, replace?: string | null): Promise<Synced> => {
    let version: string | null = null
    for (let round = 0; round < 5; round += 1) {
      version = await fkn.look()
      if (version === null && replace !== null) return { state: 'empty', version }
      if (version !== null && version !== replace && version !== (await store.read()).seen?.version) {
        const own = key
        if (!own) return { state: 'locked', version }
        const there = await fkn.read()
        if (there?.version !== version) continue
        try {
          if (!there.file) throw new Refused('damaged')
          await take(await open(there.file, own), there.file, version)
        } catch (error) {
          if (error instanceof Refused && error.why !== 'password') return { state: error.why, version }
          throw error
        }
      }
      const { file, seen } = await store.read()
      if (!file || (seen?.version === version && seen?.end === end(file))) return { state: 'done', version }
      const landed = await fkn.write(file, version)
      if (!landed) continue
      const now = await alone(async () => {
        const kept = await store.read()
        // not if this device went on with another vault meanwhile
        if (kept.file && read(kept.file).header.vault === read(file).header.vault) await store.write({ ...kept, seen: { version: landed, end: end(file) } })
        return kept.file
      })
      if (now && end(now) === end(file)) return { state: 'done', version: landed }
    }
    return { state: 'busy', version }
  }

  const there = async (fkn: Fkn, password: string) => {
    const found = await fkn.read()
    if (!found?.file) throw new Refused(found ? 'damaged' : 'password')
    return { file: found.file, version: found.version, vault: await open(found.file, password) }
  }
  const goOnWith = async ({ file, version, vault }: Awaited<ReturnType<typeof there>>, own?: Bytes) => {
    const { header } = await take(vault, file, version, own)
    // the copy at FKN still opens with the main password before, until the new one gets there
    if (!equal(header, vault.header)) throw new Refused('password')
    key = vault.key
  }

  const logins = (items: Items) =>
    Object.entries(items)
      .filter(([, { fields }]) => Object.keys(fields).length && !fields.kind)
      .map(([id, item]) => ({ id, deleted: isGone(item), fields: shown(item) }))

  return {
    sync,
    status: async () => {
      const { file, seen } = await store.read()
      return { vault: !!file, open: !!(await keyOf(file)), shared: !!seen, unsent: !!file && seen?.end !== end(file) }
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
    lock: () => void (key = undefined),
    /** Unlocks this vault for good, whatever the main password is by then. */
    key: () => key,
    changePassword: (password: string) => change((vault) => changePassword(vault, password, by())),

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
    stopSync: () => alone(async () => store.write({ file: (await store.read()).file })),
    /** Takes the vault off this device. */
    forget: () =>
      alone(async () => {
        await store.write({})
        key = undefined
      }),

    list: async () => logins((await opened(await store.read())).items),
    /** What a field held before, newest first. */
    earlier: async (id: string, field: string) => {
      const { items } = await opened(await store.read())
      return (items[id]?.fields[field] ?? []).slice(1).map(([value, [at]]) => ({ value, at }))
    },
    set: async (id: string | null, fields: Fields) => {
      const name = id ?? toHex(random(8))
      await edit((items) => set(items, { [name]: fields }, by()))
      return name
    },
    remove: (id: string) => edit((items) => remove(items, id)),
    restore: (id: string) => edit((items) => restore(items, id, by())),
    erase: (id: string) => edit((items) => erase(items, id)),
    /** Only writes values that a field never had, so that importing one file again changes nothing. */
    add: (many: Record<string, Fields>) =>
      edit((items) => {
        const had = (id: string, name: string, value: unknown) => items[id]?.fields[name]?.some(([before]) => equal(before, value))
        const fresh = Object.entries(many).map(([id, fields]) => [id, Object.fromEntries(Object.entries(fields).filter(([name, value]) => !had(id, name, value)))])
        return set(items, Object.fromEntries(fresh), by())
      }),

    /** The locked file itself. */
    backup: async () => (await store.read()).file,
    /** Shows again what a backup shows and this vault does not, and overwrites nothing. A backup of another vault needs its password. */
    bringBack: (backup: Bytes, password?: string) =>
      change(async (vault) => {
        const { items } = await open(backup, password ?? vault.key)
        const both = merge(vault.items, items)
        const gone = Object.entries(items).filter(([id, item]) => !isGone(item) && isGone(both[id]!))
        return { ...vault, items: set(both, Object.fromEntries(gone.map(([id, item]) => [id, { ...shown(item), ...shown(both[id]!) }])), by()) }
      }),
  }
}

export type Device = ReturnType<typeof startDevice>
