import { alone, store } from '../vault/disk'
import { encode, lockKey, unlockKey } from '../vault/file'
import { startVault } from '../vault/vault'
import { answer, type Call } from './bridge'
import { reach, signIn } from './fkn'
import { openPopup, startOffers } from './offer'
import type { Message } from './page/page'
import { settings } from './settings'

/** Every open page of the extension looks again. There may be none. */
const tell = () => chrome.runtime.sendMessage({ changed: true }).catch(() => {})

const { key, ...vault } = startVault(
  {
    read: store.read,
    write: async (kept) => {
      await store.write(kept)
      void tell()
    },
  },
  alone,
  (work) => reach(work).finally(tell),
)

/** The edits that are not finished have passwords in them. So they are locked with the vault, as one text, and open with it. */
const turnDraft = async (before?: string, now?: string) => {
  const { draft } = await chrome.storage.session.get<{ draft?: string | object }>('draft')
  const put = (draft: string | object) => chrome.storage.session.set({ draft })
  if (before && !now && typeof draft === 'object') await put((await lockKey(encode(JSON.stringify(draft)), Uint8Array.fromHex(before))).toHex())
  if (now && typeof draft === 'string') {
    const text = await unlockKey(Uint8Array.fromHex(draft), Uint8Array.fromHex(now))
    await put(JSON.parse(new TextDecoder().decode(text)))
  }
}

/** The browser stops this script after half a minute. The key of an open vault stays in its memory until it closes, where no website gets to. */
let kept: string | undefined
const keep = async () => {
  const now = key()?.toHex()
  if (now === kept) return
  const before = kept
  kept = now
  await (now ? chrome.storage.session.set({ key: now }) : chrome.storage.session.remove('key'))
  await turnDraft(before, now).catch(() => {}) // nobody waits for a vault because of it
  void tell()
}
const ready = (async () => {
  kept = (await chrome.storage.session.get<{ key?: string }>('key')).key
  if (kept) await vault.unlock(Uint8Array.fromHex(kept)).catch(() => {})
  await keep()
})()

const lock = async () => {
  vault.lock()
  await keep()
}
/** An alarm can come late: in Firefox it stands still while the computer sleeps. */
const lockIfLate = async () => {
  const alarm = await chrome.alarms.get('lock')
  if (alarm && alarm.scheduledTime < Date.now()) await lock()
}

const offers = startOffers({ key, ...vault })

/** What the extension's own pages can ask. The key is not among it. */
const asked = {
  ...vault,
  /** Takes with it what was typed and is not saved yet, and the sites without offers, or the next vault on this device would show them. */
  forget: async () => {
    await vault.forget()
    await chrome.storage.session.clear()
    await settings.write({ never: [] })
  },
  offer: offers.offer,
  decline: offers.decline,
  /** The person did something, so the time until the vault locks begins again. */
  use: async () => {
    const { lockAfter } = await settings.read()
    await (lockAfter ? chrome.alarms.create('lock', { delayInMinutes: lockAfter }) : chrome.alarms.clear('lock'))
  },
  signIn: async () => {
    await signIn()
    const { state } = await vault.sync()
    return !['signed out', 'shut', 'silent'].includes(state)
  },
  /** From the tab that asked for a passkey to the page where the person was. When it `opened` the vault, the popup goes on there. */
  goBack: async (own: chrome.tabs.Tab, from: number, opened: boolean) => {
    // they went on to another tab meanwhile
    if (!own.active) return chrome.tabs.remove(own.id!)
    // the question also ends by itself, and by then they may be in another program
    const { focused } = await chrome.windows.get(own.windowId)
    // by its id: Chrome would rather show another tab that was opened from that page
    const page = await chrome.tabs.update(from, { active: true }).catch(() => undefined)
    // it is gone, and with this tab the whole window could be. They go on here
    if (!page) return
    if (opened || focused) await chrome.windows.update(page.windowId, { focused: true })
    // first the tab: Chrome closes a popup when another tab goes, and Firefox opens none
    await chrome.tabs.remove(own.id!)
    if (opened) await openPopup(page).catch(() => {})
  },
}
export type Background = typeof asked

chrome.runtime.onMessage.addListener((message: Call | Message, { origin, tab, documentId }) => {
  // a page of the extension. Whoever else sends something runs in a website, and gets no answer
  if (origin === location.origin) {
    if (!('call' in message)) return undefined
    return ready.then(lockIfLate).then(() => answer(() => (asked[message.call as keyof Background] as (...given: unknown[]) => unknown)(...message.given))).finally(keep)
  }
  if ('open' in message) void openPopup(tab!).catch(() => {})
  // a frame that its page has locked in has no address of its own, so nothing can be saved for it. And nothing is kept of a private window
  if ('typed' in message && origin?.startsWith('http') && !tab!.incognito) void ready.then(lockIfLate).then(() => offers.hear(message.typed, origin, tab!.id!, documentId!)).catch(() => {})
  return undefined
})

chrome.alarms.onAlarm.addListener(async ({ name }) => {
  await ready
  if (name === 'lock') await lock()
  else if (name !== 'sync') await chrome.storage.session.remove(name)
  else {
    const { shared, unsent } = await vault.status()
    if (shared && unsent) await vault.sync()
  }
})
void (async () => {
  if (!(await chrome.alarms.get('sync'))) await chrome.alarms.create('sync', { periodInMinutes: 15 })
})()

// on a Mac, and in Edge anywhere, a browser without a window goes on
chrome.windows.onRemoved.addListener(async () => {
  if ((await chrome.windows.getAll()).length) return
  await ready
  await lock()
})

// not in Firefox, which does not say when the computer locks
chrome.idle?.onStateChanged.addListener(async (state) => {
  if (state !== 'locked' || !(await settings.read()).lockAfter) return
  await ready
  await lock()
})

// Somebody listens, so Firefox takes an update at its next start. It would close the pages of the extension at once, with an unfinished edit in them
chrome.runtime.onUpdateAvailable.addListener(() => {})

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') await chrome.tabs.create({ url: 'tab.html' })
  // Firefox puts the script into tabs that are older than the extension by itself. A tab that has it already is none the worse for a second one
  if (import.meta.env.MODE === 'firefox') return
  for (const { id, url } of await chrome.tabs.query({ url: '*://*/*' })) {
    if (url!.startsWith('https://vault.fkn.app/')) continue
    chrome.scripting.executeScript({ target: { tabId: id!, allFrames: true }, files: ['page.js'] }).catch(() => {})
  }
})
