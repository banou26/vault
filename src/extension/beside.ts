import type { Page } from '../screens/host'
import { code } from '../vault/code'
import { toLogin } from '../vault/login'
import { groupOf } from '../vault/site'
import { background } from './host'
import { isNear } from './near'
import { fill, look, type Seen } from './page/tab'

/** The web page beside the popup, with the one document of it that a login goes into: the page itself before a frame, and only a frame of its own site. */
export const beside = async (): Promise<Page | undefined> => {
  // a popup in a window of its own says in its address which tab it is for
  const asked = Number(location.search.slice(1))
  const tab = asked ? await chrome.tabs.get(asked).catch(() => undefined) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
  if (!tab?.id || !/^https?:/.test(tab.url ?? '')) return undefined
  const tabId = tab.id
  const site = new URL(tab.url!).origin
  // a page that is busy with itself does not hold up the popup
  const late = new Promise<Seen[]>((done) => setTimeout(done, 1000, []))
  const seen = (await Promise.race([look(tabId), late])).find(({ origin }) => origin === site || isNear(origin, site))
  const kinds = seen?.kinds ?? []
  const page: Page = {
    origin: seen?.origin ?? site,
    kinds,
    isNear: (address) => isNear(address, page.origin),
    fill: async (fields, before) => {
      const { sites, username, password, code: secret } = toLogin(fields)
      if (!seen || groupOf(sites, page) === 'other') return false
      const now = secret && (await code(secret).catch(() => undefined))?.code
      const filled = await fill(seen, page.origin, { username, password, before, code: now }).catch(() => [])
      if (filled.length) close()
      return filled.length > 0
    },
    // the browser can stop the background in the middle of its answer
    offer: await background.offer(tabId, kinds).catch(() => undefined),
    decline: (never) => background.decline(tabId, never),
  }
  return page
}
