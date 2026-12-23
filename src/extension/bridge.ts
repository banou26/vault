import { Refused } from '../vault/file'
import { Unreached } from '../vault/vault'

// How the extension's own pages call functions that only the background has. An error would lose its class on the way, so its reason travels alone
type Answer = { value: unknown } | { refused: Refused['why'], since?: number } | { unreached: Unreached['why'] } | { error: string }
export type Call = { call: string, given: unknown[] }

/** The background's half. */
export const answer = async (work: () => unknown): Promise<Answer> => {
  try {
    return { value: await work() }
  } catch (error) {
    if (error instanceof Refused) return { refused: error.why, since: error.since }
    if (error instanceof Unreached) return { unreached: error.why }
    return { error: String(error) }
  }
}

const ask = async (call: string, given: unknown[]) => {
  const answer: Answer = await chrome.runtime.sendMessage<Call>({ call, given })
  if ('refused' in answer) throw new Refused(answer.refused, answer.since)
  if ('unreached' in answer) throw new Unreached(answer.unreached)
  if ('error' in answer) throw new Error(answer.error)
  return answer.value
}

type Far<Functions> = {
  [Name in keyof Functions]: Functions[Name] extends (...given: infer Given) => infer Value ? (...given: Given) => Promise<Awaited<Value>> : never
}

/** The page's half: every function goes by its name to the background. */
export const far = <Functions>() =>
  new Proxy({} as Far<Functions>, { get: (_, name) => (...given: unknown[]) => ask(String(name), given) })
