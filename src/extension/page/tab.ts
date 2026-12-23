import type { Kind } from './fields'
import type { Values } from './fill'

/** A document of a tab, and what its fields are for. */
export type Seen = { tabId: number, documentId: string, origin: string, kinds: Kind[] }

/** Puts the script there first, since a tab can be older than the extension. */
const run = async <Args extends unknown[], Result>(target: chrome.scripting.InjectionTarget, func: (...args: Args) => Result, args: Args) => {
  await chrome.scripting.executeScript({ target, files: ['fill.js'], injectImmediately: true })
  return chrome.scripting.executeScript({ target, func, args, injectImmediately: true })
}

/** The documents of a tab that show fields of a sign-in: the page itself, or its frames when it has none. */
export const look = async (tabId: number): Promise<Seen[]> => {
  const lookAt = async (frames: { frameIds: number[] } | { allFrames: true }) => {
    const answers = await run({ tabId, ...frames }, () => vault.look(), []).catch(() => [])
    return answers.flatMap(({ documentId, result }) => (result?.kinds.length ? { tabId, documentId, ...result } : []))
  }
  // both at once, and one frame that is busy, such as an advert, does not hold up the page
  const [page, all] = [lookAt({ frameIds: [0] }), lookAt({ allFrames: true })]
  return (await page).length ? page : all
}

/** Whether somebody types in a tab, or did in the last five seconds. */
export const isTyping = async (tabId: number) => {
  // a page stays active for that long after a key, and also after a press, which leaves the keyboard in one of these
  const func = () => navigator.userActivation.isActive && !document.activeElement?.matches('body, a, button')
  const [answer] = await chrome.scripting.executeScript({ target: { tabId }, func, injectImmediately: true }).catch(() => [])
  return !!answer?.result
}

/** Fills one document, and only while it has the address that the login belongs to. Answers what it filled. */
export const fill = async ({ tabId, documentId }: Seen, address: string, values: Values): Promise<Kind[]> => {
  const [answer] = await run({ tabId, documentIds: [documentId] }, (...given: [string, Values]) => vault.fill(...given), [address, values])
  return answer?.result ?? []
}
