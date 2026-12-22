import type { Kind } from './fields'
import type { Values } from './fill'

/** A document of a tab, and what its fields are for. */
export type Seen = { tabId: number, documentId: string, origin: string, kinds: Kind[] }

/** Puts the script there first, since a tab can be older than the extension. */
const run = async <Args extends unknown[], Result>(target: chrome.scripting.InjectionTarget, func: (...args: Args) => Result, args: Args) => {
  await chrome.scripting.executeScript({ target, files: ['fill.js'], injectImmediately: true })
  return chrome.scripting.executeScript({ target, func, args, injectImmediately: true })
}

/** The documents of a tab that show fields of a sign-in, the page itself before its frames. */
export const look = async (tabId: number): Promise<Seen[]> => {
  const answers = await run({ tabId, allFrames: true }, () => vault.look(), []).catch(() => [])
  return answers.flatMap(({ documentId, result }) => (result?.kinds.length ? { tabId, documentId, ...result } : []))
}

/** Fills one document, and only while it has the address that the login belongs to. Answers what it filled. */
export const fill = async ({ tabId, documentId }: Seen, address: string, values: Values): Promise<Kind[]> => {
  const [answer] = await run({ tabId, documentIds: [documentId] }, (...given: [string, Values]) => vault.fill(...given), [address, values])
  return answer?.result ?? []
}
