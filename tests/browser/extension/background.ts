import { reach, signIn } from '../../../src/extension/fkn'
import { alone, store } from '../../../src/vault/disk'
import { startVault } from '../../../src/vault/vault'

const vault = startVault(store, alone, reach)
const all: Record<string, (...asked: never[]) => unknown> = { ...vault, signIn, reload: () => chrome.runtime.reload() }

/** Does what a page of the extension asks and leaves the outcome in the storage. An answer that somebody waits for would keep the background awake. */
chrome.runtime.onMessage.addListener(([id, name, ...asked]: [id: string, name: string, ...asked: never[]]) => {
  const work = async () => all[name]!(...asked)
  work()
    .then(
      (value) => ({ value }),
      (error: unknown) => ({ error: String(error) }),
    )
    .then((came) => chrome.storage.session.set({ [id]: came }))
})
