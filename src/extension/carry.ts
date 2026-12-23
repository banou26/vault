import { Unreached } from '../vault/vault'

// This runs in the empty page that `fkn.ts` opens, as one file of its own, with FKN's library in it

/** Only once something is asked: the library puts FKN's frame into the page, and until that has loaded the page itself counts as loading. */
const load = async () => {
  const { fkn } = await import('../fkn/calls')
  // Firefox hands over what the extension asks as JSON, which has no bytes
  return { ...fkn, write: (file: string, over: string | null) => fkn.write(Uint8Array.fromBase64(file), over) }
}
export type Calls = Awaited<ReturnType<typeof load>>
export type Asked = [name: keyof Calls, ...unknown[]]
export type Answer = { value: unknown } | { why: Unreached['why'] } | { error: string }

const answer = async ([name, ...asked]: Asked): Promise<Answer> => {
  try {
    const call = (await load())[name] as (...asked: unknown[]) => Promise<unknown>
    return { value: await call(...asked) }
  } catch (error) {
    return error instanceof Unreached ? { why: error.why } : { error: String(error) }
  }
}

const signIn = async () => (await import('../fkn/calls')).signIn()

const name = location.hash.slice(1)
if (name === 'sign-in') signIn().then(() => window.close(), () => (document.body.textContent = 'FKN was not reached'))
else if (import.meta.env.MODE === 'firefox') Object.assign(globalThis, { carry: answer })
else {
  const end = `https://${chrome.runtime.id}.chromiumapp.org/`
  const port = chrome.runtime.connect({ name })
  port.onMessage.addListener(async (asked: Asked) => port.postMessage(await answer(asked)))
  // the address that ends an unseen page. The port also closes when the extension was stopped or updated in the middle
  port.onDisconnect.addListener(() => location.replace(end))
}
