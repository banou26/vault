import type { Page } from '../screens/host'
import { newId, toLogin } from '../vault/login'
import { groupOf } from '../vault/site'
import { hostOf } from '../vault/tidy'
import type { Vault } from '../vault/vault'
import { isNear } from './near'
import type { Typed } from './page/page'
import { look } from './page/tab'
import { settings } from './settings'

/** What somebody typed in a tab. `id` is for a new login, and `turn` tells one sign-in from the next one. */
type Waiting = Typed & { id: string, site: string, turn: string }

const isSame = (one: unknown, other: string) => typeof one === 'string' && one.trim().toLowerCase() === other.trim().toLowerCase()

/** What the vault does not have of a sign-in, a new account or a new password. An update is the password and nothing else. */
export const compare = (typed: Omit<Waiting, 'turn'>, logins: Awaited<ReturnType<Vault['list']>>, near: typeof isNear): Page['offer'] => {
  const { id, site, username, password, newPassword } = typed
  const now = newPassword ?? password
  const page = { origin: site, isNear: (address: string) => near(address, site) }
  const meant = logins.filter(({ deleted, fields }) =>
    !deleted && toLogin(fields).sites.some(page.isNear) && (!username || !fields.username || isSame(fields.username, username)))
  if (meant.some(({ fields }) => fields.password === now)) return undefined
  const [known] = [
    // only at this very address, since two services of one company can know somebody by the same name
    meant.filter(({ fields }) => username && fields.username && groupOf(toLogin(fields).sites, page) === 'here'),
    // a new password is for the login with the one before, or for the only one there
    meant.filter(({ fields }) => newPassword && password && fields.password === password),
    meant.filter(() => newPassword && !username && meant.length === 1),
  ].flat()
  return known ? { id: known.id, fields: { password: now } } : { id, fields: { name: hostOf(site), username, password: now, [`site ${site}`]: true } }
}

/** A badge without a word. An ordinary space would leave a thin line of it in Firefox. */
const DOT = '\u00a0'
const nameOf = (tabId: number) => `typed ${tabId}`
const read = async (tabId: number) => (await chrome.storage.session.get<Record<string, Waiting | undefined>>(nameOf(tabId)))[nameOf(tabId)]
const drop = (tabId: number) => chrome.storage.session.remove(nameOf(tabId))

/** What somebody typed to sign in waits in memory for five minutes, one sign-in for each tab. */
export const startOffers = (vault: Pick<Vault, 'key' | 'list' | 'status'>) => {
  // Firefox would make it red, and nothing is wrong
  void chrome.action.setBadgeBackgroundColor({ color: '#2a5cab' })

  /** Nothing while the vault is locked, and what it has already does not wait any longer. */
  const offer = async (tabId: number) => {
    const typed = await read(tabId)
    if (!vault.key() || !(typed?.password || typed?.newPassword)) return undefined
    const found = compare(typed, await vault.list(), isNear)
    if (!found) await drop(tabId)
    return found
  }

  /** Keeps a dot on the button, and opens the popup once the page has shown no field for a password or a code for a second. */
  const watch = async (tabId: number, turn: string) => {
    let opens = !!vault.key()
    for (let calm = 0; (await read(tabId))?.turn === turn; await new Promise((done) => setTimeout(done, 1000))) {
      const tab = await chrome.tabs.get(tabId).catch(() => undefined)
      if (!tab) return drop(tabId)
      await chrome.action.setBadgeText({ tabId, text: DOT }) // a browser takes it away when the tab goes on to another page
      if (!opens) continue
      const isShown = tab.active && tab.status === 'complete' && tab.url?.startsWith('http')
      const isReady = isShown && (await look(tabId)).every(({ kinds }) => kinds.every((kind) => kind === 'username'))
      calm = isReady ? calm + 1 : 0
      if (calm > 1) opens = await chrome.action.openPopup({ windowId: tab.windowId }).then(() => false, () => true)
    }
    if (!(await read(tabId))) await chrome.action.setBadgeText({ tabId, text: '' })
  }

  return {
    offer,
    /** Takes in what a page says. A sign-in can be spread over two pages, so a username waits for its password. */
    hear: async (typed: Typed, site: string, tabId: number) => {
      const turn = newId()
      const isWanted = await navigator.locks.request('typed', async () => {
        const { offers, never } = await settings.read()
        if (!offers || never.includes(site) || !(await vault.status()).vault) return false
        const before = await read(tabId)
        const { id, username } = before && isNear(before.site, site) ? before : { id: newId(), username: undefined }
        await chrome.storage.session.set({ [nameOf(tabId)]: { id, username, ...typed, site, turn } })
        await chrome.alarms.create(nameOf(tabId), { delayInMinutes: 5 })
        return !!(typed.password || typed.newPassword)
      })
      if (isWanted && (!vault.key() || (await offer(tabId)))) await watch(tabId, turn)
    },
    decline: async (tabId: number, never: boolean) => {
      const typed = await read(tabId)
      await drop(tabId)
      if (typed && never) await settings.write({ never: [...(await settings.read()).never, typed.site] })
    },
  }
}
