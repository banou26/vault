import { type Reach, Unreached } from '../../../../src/vault/vault'

// Stands in for src/extension/fkn.ts: one account, which a test finds under `fkn` in the storage of the extension

type Account = { why?: Unreached['why'], file?: string, version: number }
const read = async (): Promise<Account> => (await chrome.storage.local.get<{ fkn?: Account }>('fkn')).fkn ?? { why: 'signed out', version: 0 }
const versionOf = ({ file, version }: Account) => (file ? `made-up ${version}` : null)

export const reach: Reach = async (work) => {
  const { why } = await read()
  if (why) throw new Unreached(why)
  return work({
    look: async () => versionOf(await read()),
    read: async () => {
      const account = await read()
      return account.file ? { version: versionOf(account)!, file: Uint8Array.fromHex(account.file) } : null
    },
    write: async (file, over) => {
      const account = await read()
      if (versionOf(account) !== over) return null
      const next = { file: file.toHex(), version: account.version + 1 }
      await chrome.storage.local.set({ fkn: next })
      return versionOf(next)
    },
    name: async () => 'Ben',
  })
}

/** The person signs in at once. */
export const signIn = async () => {
  const { file, version } = await read()
  await chrome.storage.local.set({ fkn: { ...(file && { file }), version } })
}
