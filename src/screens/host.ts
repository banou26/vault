import type { Fields } from '../vault/items'
import type { Login } from '../vault/login'
import type { Vault } from '../vault/vault'

/** The choices of this device. */
export type Settings = {
  /** Minutes without use until the vault locks. Without a number it stays open until the browser closes, on the website until the tab does. */
  lockAfter?: number
  /** The icon in the fields of web pages, only in the extension. */
  icon: boolean
  /** The offers to save, only in the extension, and the sites that get none. */
  offers: boolean
  never: string[]
}

/**
 * The edits that are not finished, one for each login and the last one at the end. A new login has an id that the vault does not know yet, from the moment
 * its form opens. `before` is what the form began with, and `origin` the web page beside it.
 */
export type Draft = { id: string, before: Login, after: Login, origin?: string }[]

/** The web page beside the popup. */
export type Page = {
  /** Such as `https://shop.example`, with the port if there is one. */
  origin: string
  /** What the fields of a sign-in there are for. Empty when it shows none. */
  kinds: ('username' | 'password' | 'newPassword' | 'code')[]
  /** Whether an address has the same registrable domain, by the browser's own list. */
  isNear: (address: string) => boolean
  /**
   * Fills it and closes the popup. Answers `false` when that page is gone, and then nothing was filled.
   * `before` is the password from before an edit, for a page that asks for the old one and the new one. It is empty for a new login.
   */
  fill: (fields: Fields, before?: string) => Promise<boolean>
  /** What somebody typed there that the vault does not have. `id` is the login it belongs to, or one that the vault does not know yet. */
  offer?: { id: string, fields: Fields }
  /** Drops the offer, for now or for this site for ever. */
  decline: (never: boolean) => Promise<void>
}

/** What differs between the places where the screens show: the website, the extension's tab and its popup. */
export type Host = {
  /** The key stays out of every screen. */
  vault: Omit<Vault, 'key'>
  /** Calls `heard` when something changed that this window did not do: another window's edit, a sync, a lock. Answers how to stop. */
  listen: (heard: () => void) => () => void
  /** Shows FKN's own sign-in, or its unlock. Answers whether FKN can be asked now. A popup is closed by then. */
  signIn: () => Promise<boolean>
  settings: { read: () => Promise<Settings>, write: (change: Partial<Settings>) => Promise<void> }
  /** Keeps the edits while a popup is closed. The extension gives them back only while the vault is open. */
  draft: { read: () => Promise<Draft | undefined>, write: (draft?: Draft) => Promise<void> }
  /** Only on the website, in a browser that deletes what a site keeps after a week without a visit. */
  erases?: boolean
  /** Only in the popup. */
  page?: Page
  /** Only in the popup, which closes when a file or a passkey is asked for: goes on in the extension's tab, at a place such as `#settings`. */
  openTab?: (place: string) => Promise<void>
  /** Only in the extension's tab: what is still to do in this browser after installing, in its own words. A step without `start` is the person's. */
  steps?: () => Promise<{ name: string, start?: () => Promise<void> }[]>
}
