import type { Page } from '../screens/host'
import { newId, toLogin } from '../vault/login'
import { groupOf } from '../vault/site'
import { hostOf } from '../vault/tidy'
import type { Vault } from '../vault/vault'
import { isNear } from './near'
import type { Kind } from './page/fields'
import type { Typed } from './page/page'
import { isTyping, look } from './page/tab'
import { settings } from './settings'

/**
 * What somebody typed in a tab. `id` is for a new login, and `turn` tells one sign-in from the next one. `alone` is a username that came without a
 * password: a sign-in can be spread over two pages.
 */
type Waiting = Typed & { id: string, site: string, turn: string, alone?: string }

const isSame = (one: unknown, other: string) => typeof one === 'string' && one.trim().toLowerCase() === other.trim().toLowerCase()

/** What the vault does not have of a sign-in, a new account or a new password. An update is the password and nothing else. */
export const compare = (typed: Omit<Waiting, 'turn'>, logins: Awaited<ReturnType<Vault['list']>>): Page['offer'] => {
  const { id, site, username, password, newPassword } = typed
  const now = newPassword ?? password
  const page = { origin: site, isNear: (address: string) => isNear(address, site) }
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

/** A window that a website opened for itself has no button of ours, so there the popup is a window as well. */
export const openPopup = async ({ id, windowId }: chrome.tabs.Tab) => {
  const { type } = await chrome.windows.get(windowId)
  await (type === 'normal' ? chrome.action.openPopup({ windowId }) : chrome.windows.create({ type: 'popup', url: `popup.html?${id}`, width: 380, height: 600 }))
}

/** What somebody typed to sign in waits in memory for five minutes, one sign-in for each tab. */
export const startOffers = (vault: Pick<Vault, 'key' | 'list' | 'status'>) => {
  // Firefox would make it red, and nothing is wrong
  void chrome.action.setBadgeBackgroundColor({ color: '#2a5cab' })

  /** Nothing while the vault is locked, and what it has already does not wait any longer. `kinds` are the fields that the page shows now. */
  const offer = async (tabId: number, kinds: Kind[] = []) => {
    const typed = await read(tabId)
    if (!vault.key() || !(typed?.password || typed?.newPassword)) return undefined
    const found = compare(typed, await vault.list())
    if (!found) await drop(tabId)
    // a page that still asks did not take the password, or not yet, and the person came to fill
    return typed.newPassword || !kinds.length ? found : undefined
  }

  /** Keeps a dot on the button, and opens the popup once page and person have been calm for a second. After the vault was locked there is only the dot. */
  const watch = async (tabId: number, { site, turn, newPassword }: Waiting, documentId: string) => {
    let opens = true
    for (let calm = 0; (await read(tabId))?.turn === turn; await new Promise((done) => setTimeout(done, 1000))) {
      // again each time, since a browser takes it away when the tab goes on to another page. Either call can be the first to say that the tab is gone
      const tab = await chrome.action.setBadgeText({ tabId, text: DOT }).then(() => chrome.tabs.get(tabId)).catch(() => undefined)
      if (!tab) return drop(tabId)
      const seen = await look(tabId)
      // another page of this website that wants the password again: it did not take this one
      const asksAgain = seen.some(({ origin, documentId: other, kinds }) =>
        other !== documentId && isNear(origin, site) && kinds.includes('password') && !kinds.includes('newPassword'))
      if (asksAgain && !newPassword) await drop(tabId)
      opens &&= !!vault.key()
      calm = opens && tab.active && tab.url?.startsWith('http') && !seen.length && !(await isTyping(tabId)) ? calm + 1 : 0
      if (calm > 1) opens = await openPopup(tab).then(() => false, () => true)
    }
    // a sign-in that came after this one sets its own again
    await chrome.action.setBadgeText({ tabId, text: '' })
  }

  return {
    offer,
    /** Takes in what a document says. */
    hear: async (typed: Typed, site: string, tabId: number, documentId: string) => {
      const heard = await navigator.locks.request('typed', async () => {
        const { offers, never } = await settings.read()
        if (!offers || never.includes(site) || !(await vault.status()).vault) return undefined
        const before = await read(tabId)
        const turn = newId()
        const isWhole = typed.password || typed.newPassword
        // the same username once more, alone: the website did not take the password, and wants to know where to send a new one
        const isRefused = !isWhole && !before?.newPassword && isSame(before?.username, typed.username!)
        const waits: Waiting = before && !isRefused && isNear(before.site, site) ? before : { id: newId(), site, turn }
        // another one that comes alone leaves the sign-in that waits as it is: the next page can ask for one more address
        const next: Waiting = isWhole ? { id: waits.id, username: waits.alone ?? waits.username, ...typed, site, turn } : { ...waits, alone: typed.username }
        await chrome.storage.session.set({ [nameOf(tabId)]: next })
        await chrome.alarms.create(nameOf(tabId), { delayInMinutes: 5 })
        return isWhole ? next : undefined
      })
      if (heard && (!vault.key() || (await offer(tabId)))) await watch(tabId, heard, documentId)
    },
    decline: async (tabId: number, never: boolean) => {
      const typed = await read(tabId)
      await drop(tabId)
      if (typed && never) await settings.write({ never: [...(await settings.read()).never, typed.site] })
    },
  }
}
