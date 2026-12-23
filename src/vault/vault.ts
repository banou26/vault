import { type Alone, type Fkn, startDevice, type Store, type Synced } from './device'

/** FKN could not be asked: nobody is signed in, its own lock is shut, or no answer came in time. */
export class Unreached extends Error {
  why: 'signed out' | 'shut' | 'silent'
  constructor(why: Unreached['why']) {
    super(why)
    this.why = why
  }
}

/** `account` is whose an `empty` account is, so that the person can say yes to it. */
export type Outcome = { state: Synced['state'] | Unreached['why'], version: string | null, account?: string }

/** Gives FKN for as long as the work takes. The extension opens a page for that. */
export type Reach = <T>(work: (fkn: Fkn & { name: () => Promise<string> }) => Promise<T>) => Promise<T>

/** Everything that a screen can ask of the vault. */
export const startVault = (store: Store, alone: Alone, reach: Reach) => {
  let last: Outcome | undefined
  /** `over` and `asked` are the version and the account of the outcome that the person said yes to. */
  const attempt = async (over?: string | null, asked?: string) => {
    try {
      last = await reach(async (fkn) => {
        // an empty account has no version, and somebody else may have signed in since the person was asked
        const isAsked = over !== null || (await fkn.name()) === asked
        const met = await device.sync(fkn, isAsked ? over : undefined)
        return met.state === 'empty' ? { ...met, account: await fkn.name() } : met
      })
    } catch (error) {
      if (!(error instanceof Unreached)) throw error
      last = { state: error.why, version: null }
    }
    return last
  }

  let running: Promise<Outcome> | undefined
  let changed = false
  /** One at a time. Whoever asks meanwhile shares the one that is running, or gets the one after it if something was changed since it began. */
  const sync = (): Promise<Outcome> => {
    if (running) return changed ? running.catch(() => {}).then(sync) : running
    changed = false
    running = attempt().finally(() => (running = undefined))
    return running
  }

  // the first sync is a button. After it every change goes out by itself, and what fails here is tried again later
  const device = startDevice(store, alone, async () => {
    changed = true
    if ((await store.read()).seen) await sync()
  })

  return {
    ...device,
    /** `last` is what the last sync of this window came to. */
    status: async () => ({ ...(await device.status()), last }),
    sync,
    /** Puts this vault in the place of what a sync met there. */
    replace: attempt,
    unlockFrom: (password: string) => reach((fkn) => device.unlockFrom(fkn, password)),
    other: (password: string) => reach((fkn) => device.other(fkn, password)),
    join: (password: string, version: string) => reach((fkn) => device.join(fkn, password, version)),
  }
}

export type Vault = ReturnType<typeof startVault>
