import { info, login } from '@fkn/lib/account'
import { encryption, isConflict, isNotFound, list, promises, readFileSealed, unlock } from '@fkn/lib/cloud/fs'
import { E2E_STALE_EPOCH_MESSAGE } from '@fkn/lib/messages'

import type { Fkn } from '../vault/device'
import type { Bytes } from '../vault/file'
import { Unreached } from '../vault/vault'

const path = 'vault'

/** How the errors begin with which FKN says that it cannot be asked just now. Any other one is a mistake of ours. */
const reasons: [Unreached['why'], RegExp][] = [
  ['signed out', /^(storage: not connected|Not signed in)/],
  ['shut', /^(storage locked|This account has no encryption keys)/],
  ['silent', /^(storage: (api unreachable|read failed|write failed|the )|storage query failed|FKN: the broker was replaced|Superseded key|Upload not found)/],
]

/** Half a minute lets a slow line send a vault, and Chrome gives the extension's page one minute for all of its calls. */
const call =
  <Asked extends unknown[], Answer>(work: (...asked: Asked) => Promise<Answer>) =>
  async (...asked: Asked): Promise<Answer> => {
    const late = new Promise<never>((_, reject) => setTimeout(reject, 30_000, new Unreached('silent')))
    try {
      return await Promise.race([work(...asked), late])
    } catch (error) {
      const why = reasons.find(([, words]) => error instanceof Error && words.test(error.message))?.[0]
      throw why ? new Unreached(why) : error
    }
  }

/**
 * Asked before every read and write. With its key shut FKN would answer those with a card, which nobody sees, and wait for a person. Only the error of
 * `list` tells "signed out" from "shut".
 */
const there = async () => {
  const stamp = (await list()).find((file) => file.path === path)?.updatedAt
  const { unlocked, keyEpoch } = await encryption()
  if (!unlocked) throw new Unreached('shut')
  return { epoch: keyEpoch, version: stamp ? `${keyEpoch} ${stamp}` : null }
}

/** The vault's file in the FKN account of whoever is signed in. Each call answers within half a minute, or throws why not. */
export const fkn = {
  look: call(async () => (await there()).version),
  read: call(async (): ReturnType<Fkn['read']> => {
    const { epoch, version } = await there()
    try {
      const { data, updatedAt } = await readFileSealed(path)
      return { version: `${epoch} ${updatedAt}`, file: new Uint8Array(data) }
    } catch (error) {
      if (isNotFound(error)) return null
      if (version && error instanceof Error && error.message.startsWith(E2E_STALE_EPOCH_MESSAGE)) return { version }
      throw error
    }
  }),
  write: call(async (file: Bytes, over: string | null) => {
    const { epoch } = await there()
    try {
      return `${epoch} ${await promises.writeFile(path, file, { ifUpdatedAt: over && over.slice(over.indexOf(' ') + 1) })}`
    } catch (error) {
      if (isConflict(error)) return null
      throw error
    }
  }),
  name: call(async () => {
    const account = await info()
    if (!account) throw new Unreached('silent')
    return account.name
  }),
}

/** Shows FKN's cards in this page until the person is signed in and FKN's key is open, or closes them. Answers whether FKN can be asked now. */
export const signIn = async () => {
  // whether FKN is there at all, since the two after it have no limit: they wait for the person
  await call(encryption)()
  await login()
  return unlock()
}
