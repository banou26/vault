import { alone, store } from '../vault/disk'
import { startVault } from '../vault/vault'
import { answer, type Call } from './bridge'
import { reach, signIn } from './fkn'
import { startOffers } from './offer'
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

/** The browser stops this script after half a minute. The key of an open vault stays in its memory until it closes, where no website gets to. */
let kept: string | undefined
const keep = async () => {
  const now = key()?.toHex()
  if (now === kept) return
  kept = now
  await (now ? chrome.storage.session.set({ key: now }) : chrome.storage.session.remove('key'))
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
}
export type Background = typeof asked

/** A small window that a website opened has no button of ours, so there the popup is a window as well. */
const openPopup = async ({ id, windowId }: chrome.tabs.Tab) => {
  const { type } = await chrome.windows.get(windowId)
  await (type === 'normal' ? chrome.action.openPopup({ windowId }) : chrome.windows.create({ type: 'popup', url: `popup.html?${id}`, width: 380, height: 600 }))
}

chrome.runtime.onMessage.addListener((message: Call | Message, { origin, tab, documentId }) => {
  // a page of the extension. Whoever else sends something runs in a website, and gets no answer
  if (origin === location.origin) {
    if (!('call' in message)) return undefined
    return ready.then(lockIfLate).then(() => answer(() => (asked[message.call as keyof Background] as (...given: unknown[]) => unknown)(...message.given))).finally(keep)
  }
  if ('open' in message) void openPopup(tab!).catch(() => {})
  // a frame that its page has locked in has no address of its own, so nothing can be saved for it
  if ('typed' in message && origin?.startsWith('http')) void ready.then(lockIfLate).then(() => offers.hear(message.typed, origin, tab!.id!, documentId!)).catch(() => {})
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

// Firefox does not say when the computer locks
chrome.idle.onStateChanged.addListener(async (state) => {
  if (state !== 'locked' || !(await settings.read()).lockAfter) return
  await ready
  await lock()
})

// Somebody listens, so Firefox takes an update at its next start. It would close the pages of the extension at once, with an unfinished edit in them
chrome.runtime.onUpdateAvailable.addListener(() => {})

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') await chrome.tabs.create({ url: 'tab.html' })
  // Firefox puts the script into tabs that are older than the extension by itself, and after an update of Chrome there are none
  if (import.meta.env.MODE === 'firefox' || reason === 'chrome_update') return
  for (const { id, url } of await chrome.tabs.query({ url: '*://*/*' })) {
    if (url!.startsWith('https://vault.fkn.app/')) continue
    chrome.scripting.executeScript({ target: { tabId: id!, allFrames: true }, files: ['page.js'] }).catch(() => {})
  }
})
