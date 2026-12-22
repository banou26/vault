import './extension.css'

import type { Draft, Host } from '../screens/host'
import type { Vault } from '../vault/vault'
import type { Background } from './background'
import { far } from './bridge'
import { settings } from './settings'

export const background = far<Background>()

/** What the popup and the tab have in common. */
export const host: Host = {
  // all but the key, which stays in the background
  vault: background as unknown as Vault,
  listen: (heard) => {
    const hear = (message: object) => {
      if ('changed' in message) heard()
    }
    chrome.runtime.onMessage.addListener(hear)
    return () => chrome.runtime.onMessage.removeListener(hear)
  },
  signIn: background.signIn,
  settings: {
    read: settings.read,
    write: async (change) => {
      await settings.write(change)
      await background.use()
    },
  },
  draft: {
    read: async () => (await chrome.storage.session.get<{ draft?: Draft }>('draft')).draft,
    write: (draft) => (draft ? chrome.storage.session.set({ draft }) : chrome.storage.session.remove('draft')),
  },
}

// opening one of these pages counts too
void background.use()
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => void background.use(), true)
