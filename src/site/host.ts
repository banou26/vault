import type { Draft, Host, Settings } from '../screens/host'
import type { Kept, Store } from '../vault/device'
import { alone, store } from '../vault/disk'
import { equal } from '../vault/items'
import { startVault } from '../vault/vault'
import { reach, signIn } from './fkn'

const MINUTE = 60_000

/** Tells every window of this site to look again, this one too: a channel does not hear itself, so each listener has one of its own. */
const channel = new BroadcastChannel('vault')
const tell = () => channel.postMessage(null)
// each window has opened the vault for itself, so a lock that somebody asks for goes to all of them
channel.onmessage = ({ data }) => data === 'lock' && vault.lock()

let isAsked = false
const told: Store = {
  read: async () => {
    const kept = await store.read()
    if (kept.file && !isAsked) {
      isAsked = true
      // so that the browser never clears this site when the disk gets full. Firefox asks the person, so nobody waits for the answer
      navigator.storage.persist()
    }
    return kept
  },
  write: async (kept: Kept) => {
    await store.write(kept)
    tell()
  },
}

const vault = startVault(told, alone, reach)

const read = (): Settings => ({ icon: false, offers: false, never: [], ...JSON.parse(localStorage.getItem('settings') ?? '{}') })

let used = Date.now()
const lockLater = () => {
  const { lockAfter } = read()
  if (!lockAfter || !vault.key() || Date.now() - used < lockAfter * MINUTE) return
  vault.lock()
  tell()
}
// timers stand still while a computer sleeps, so whatever comes first looks at the clock, and only then counts as use
const use = () => {
  lockLater()
  used = Date.now()
}
for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove']) addEventListener(type, use, { capture: true, passive: true })
document.addEventListener('visibilitychange', lockLater)
setInterval(lockLater, MINUTE / 6)

/** What waits here goes out also while the vault is locked. */
const send = async () => {
  const { shared, unsent } = await vault.status()
  if (shared && unsent) await vault.sync()
}
const sendLater = () => send().then(tell, () => {})
sendLater()
setInterval(sendLater, 15 * MINUTE)

// it holds passwords, so it stays in this page, and the browser asks before they are gone: also the one of a new login, which may be in use already. Once
// its form was left without a letter it asks no more, since nobody would know what for
let draft: Draft = []
addEventListener('beforeunload', (event) => {
  if (draft.some(({ before, after }) => location.hash === '#edit' || !equal(before, after))) event.preventDefault()
})

export const host: Host = {
  vault: {
    ...vault,
    lock: () => {
      vault.lock()
      channel.postMessage('lock')
    },
  },
  listen: (heard) => {
    const ear = new BroadcastChannel('vault')
    ear.onmessage = heard
    return () => ear.close()
  },
  signIn,
  // Safari, on a Mac, too, unless Vault is in the Dock or on the Home Screen
  erases: navigator.vendor.startsWith('Apple') && !matchMedia('(display-mode: standalone)').matches,
  settings: {
    read: async () => read(),
    write: async (change) => localStorage.setItem('settings', JSON.stringify({ ...read(), ...change })),
  },
  draft: { read: async () => draft, write: async (next = []) => void (draft = next) },
}
