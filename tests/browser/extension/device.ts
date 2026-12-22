import { expect } from '@playwright/test'

import { openChromium } from './chromium'
import { openFirefox } from './firefox'
import type { openNetwork } from './network'

/** A device of a person: a browser with a fresh profile, and in it the extension with the background of the tests. */
export const openDevice = async (name: 'chrome' | 'firefox', { args, prefs }: Awaited<ReturnType<typeof openNetwork>>, build = 'test') => {
  const browser =
    name === 'chrome'
      ? await openChromium({ build: `build/${build}-chrome`, args })
      : // shorter than FKN may take, so that a background that does not stay awake is noticed
        await openFirefox({ build: `build/${build}-firefox`, prefs: { ...prefs, 'extensions.background.idle.timeout': 20_000 } })
  const popup = await browser.page('popup.html')
  const evaluate = (expression: string): Promise<any> => popup.evaluate(expression)
  // Playwright knows no page without a tab. Chrome does, and names one twice. The session is in a page that stays when the extension is loaded again
  const session = 'context' in browser ? await browser.context.newCDPSession(browser.context.pages()[0]!) : undefined
  const targets = async () => (await session!.send('Target.getTargets', { filter: [{}] })).targetInfos

  return {
    ...browser,
    evaluate,
    /** The addresses of our pages at the vault's site that are loaded, seen or not. */
    open: async () => {
      const all = session ? await targets() : await browser.documents()
      return [...new Set(all.map(({ url }) => url).filter((url) => /^https?:\/\/[^/]+\/carry\//.test(url)))]
    },
    /** What came of something that the background was asked to do, by its name in `background.ts`. */
    ask: async (...asked: [name: string, ...unknown[]]) => {
      const id = crypto.randomUUID()
      await evaluate(`chrome.runtime.sendMessage(${JSON.stringify([id, ...asked])})`)
      const came = () => evaluate(`chrome.storage.session.get('${id}').then((all) => all['${id}'])`)
      // FKN gets half a minute for an answer
      await expect.poll(came, { timeout: 40_000 }).toBeTruthy()
      return came()
    },
  }
}
