import { render } from 'preact'

import { App } from '../screens/app'
import type { Page } from '../screens/host'
import { beside } from './beside'
import { background, host } from './host'

/** The tab's address says which page the popup is beside, as that of a popup in a window of its own does. */
const openTab = async (place: string) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const { windowId } = await chrome.tabs.create({ url: `tab.html${location.search || `?${tab?.id}`}${place}` })
  // not in front yet when this popup is a window of its own, and Firefox lets only the tab in front ask for a passkey
  await chrome.windows.update(windowId, { focused: true })
  close()
}
/** The key has it start again, since an offer comes first. */
const show = (page?: Page) => render(<App key={page?.offer?.id ?? ''} host={{ ...host, openTab, page }} />, document.getElementById('app')!)

const page = await beside()
show(page)
/** While the vault is locked nobody can tell whether what was typed is new. Later the person is busy with something else here. */
const offerOnceOpen = async () => {
  if (!page || page.offer || (await background.status()).open) return
  const stop = host.listen(async () => {
    if (!(await background.status()).open) return
    stop()
    const { offer } = (await beside()) ?? {}
    if (offer) show({ ...page, offer })
  })
}
void offerOnceOpen()

// Firefox does not always hand the keyboard to a popup that was opened by a script. Asked again it does: 18 times of 18, against 10
if (import.meta.env.MODE === 'firefox') {
  for (const later of [60, 150, 300]) {
    setTimeout(() => {
      focus()
      if (document.activeElement instanceof HTMLElement) document.activeElement.focus()
    }, later)
  }
}
