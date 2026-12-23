import { createContext, type RefObject } from 'preact'
import { useContext } from 'preact/hooks'

import type { Fields } from '../vault/items'
import { isLogin, type Login, toLogin } from '../vault/login'
import { hostOf } from '../vault/tidy'
import type { Vault } from '../vault/vault'
import type { Draft, Host } from './host'

export type Status = Awaited<ReturnType<Vault['status']>>
/** `name` is never empty, and `text` is what a search looks through. */
export type Item = { id: string, deleted: boolean, fields: Fields, login: Login, name: string, text: string }

/** What every screen gets from the app. */
export type Here = {
  host: Host
  status: Status
  /** All items by their names, the deleted ones too. */
  items: Item[]
  /** Reads the vault again. Whoever changed something waits for it before they go on. */
  refresh: () => Promise<void>
  /** The popup opens most places in the extension's tab instead. */
  go: (place: string, replace?: boolean) => void
  draft: Draft
  /** Without an `edit` that login has none any more. */
  keep: (id: string, edit?: Draft[number]) => Promise<void>
  /** How the list was left, for the way back to it. */
  list: RefObject<{ query: string, rows: number, top: number }>
}

export const Context = createContext<Here | undefined>(undefined)
export const useHere = () => useContext(Context)!

/** Without case and accents. */
export const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

const order = new Intl.Collator(undefined, { numeric: true }).compare

export const toItem = ({ id, deleted, fields }: { id: string, deleted: boolean, fields: Fields }): Item => {
  const login = toLogin(fields)
  const name = login.name || hostOf(login.sites[0] ?? '') || login.username || 'No name'
  return { id, deleted, fields, login, name, text: plain([name, login.username, ...login.sites, login.folder].join('\n')) }
}

const number = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** Such as `500 logins, 12 notes`. */
export const countOf = (all: { fields: Fields }[]) => {
  const logins = all.filter(({ fields }) => isLogin(fields)).length
  const notes = all.length - logins
  return [(logins || !notes) && number(logins, 'login'), notes && number(notes, 'note')].filter(Boolean).join(', ')
}

/**
 * By the word and not by its class, which an error loses on its way out of the extension's background. `memory`: a main password needs 64 MiB for a moment,
 * and each browser says in its own words that they are not there.
 */
export const whyOf = (error: unknown) => (error as { why?: string }).why ?? (/RangeError|out of memory/.test(String(error)) ? 'memory' : '')

/** `why` this device's copy cannot be used: the disk gave back something else than was written, or a newer version of Vault wrote it. */
export type Seen = { status: Status, items: Item[], why?: 'damaged' | 'newer' }
const CLOSED: Status = { vault: true, open: false, shared: false, unsent: false, passkey: undefined, last: undefined }

/** Looks again until the disk answers. `wait` hears each time that it did not. */
export const look = async (vault: Host['vault'], wait: () => void): Promise<Seen> => {
  try {
    const status = await vault.status()
    const items = status.open ? (await vault.list()).map(toItem).sort((a, b) => order(a.name, b.name)) : []
    return { status, items }
  } catch (error) {
    const why = whyOf(error)
    if (why === 'damaged' || why === 'newer') return { status: CLOSED, items: [], why }
    // it was locked in between, or the disk did not answer: an iPhone stops the process for it while Vault is in the background
    if (why !== 'password') wait()
    await new Promise((done) => setTimeout(done, 1000))
    return look(vault, wait)
  }
}

export const WORDS: Record<string, string> = {
  password: 'Wrong password',
  empty: 'No vault in this account',
  other: 'Another vault in this account',
  newer: 'Update Vault to sync',
  damaged: 'The copy at FKN does not open',
  'signed out': 'Signed out of FKN',
  shut: 'FKN is locked',
  silent: 'FKN was not reached',
  memory: 'Not enough memory',
}
export const FILE_WORDS: typeof WORDS = { ...WORDS, newer: 'Update Vault to open it', damaged: 'Not a file that Vault can read' }

/** Such as `22 Dec`, with the year when it is another one. */
export const dayOf = (at: number) => {
  const year = new Date(at).getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year })
}

/** What to say about an error, or nothing for one that nobody thought of. */
export const wordsFor = (error: unknown, words = WORDS) => {
  const { since } = error as { since?: number }
  return since ? `${words.password}. It was set on ${dayOf(since)}` : words[whyOf(error)]
}
