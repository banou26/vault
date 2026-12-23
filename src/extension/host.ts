import type { Draft, Host } from '../screens/host'
import type { Background } from './background'
import { far } from './bridge'
import { settings } from './settings'

export const background = far<Background>()

/** What the popup and the tab have in common. */
export const host: Host = {
  vault: background,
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
    read: async () => {
      const { draft } = await chrome.storage.session.get<{ draft?: Draft | string }>('draft')
      return typeof draft === 'object' ? draft : undefined
    },
    write: (draft) => (draft ? chrome.storage.session.set({ draft }) : chrome.storage.session.remove('draft')),
  },
}

// opening one of these pages counts too
void background.use()
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => void background.use(), true)

/**
 * Firefox (159) asks whether it should keep what stands in a password field as soon as its form is sent, before any listener hears of that. Here it would
 * be the main password. So no form of these pages is sent, and its listeners hear of it all the same.
 */
HTMLFormElement.prototype.requestSubmit = function () {
  this.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }))
}
// Enter in a field comes as a click on the button, too
addEventListener('click', (event) => {
  const { form, type } = (event.target as Element).closest('button') ?? {}
  if (!form || type !== 'submit') return
  event.preventDefault()
  form.requestSubmit()
})
