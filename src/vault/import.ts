import { fromBitwarden } from './bitwarden'
import { fromCsv } from './csv'
import { type Bytes, encode, nameOf, read, Refused } from './file'
import { equal, type Fields } from './items'
import { several } from './login'

const isBackup = (file: Bytes) => {
  try {
    return !!read(file)
  } catch (error) {
    return (error as Refused).why === 'newer'
  }
}

/**
 * By site and username, so that a new password finds its login again. Where several logins share those, all that is in a login names it, and one that was
 * changed since comes in as one more.
 */
const withIds = async (found: { id?: string | null, fields: Fields }[]): Promise<Record<string, Fields>> => {
  const shared = Map.groupBy(found, ({ fields }) => JSON.stringify([several(fields, 'site')[0]?.[0] ?? fields.name, fields.username]))
  const named = [...shared].flatMap(([name, all]) =>
    all.map(async ({ id, fields }) => {
      const text = all.every((other) => equal(other.fields, fields)) ? name : JSON.stringify(fields)
      return [id || (await nameOf(encode(text))).slice(0, 16), fields] as const
    }),
  )
  return Object.fromEntries(await Promise.all(named))
}

/**
 * What a file of another password manager holds, for `add` of a device. Each id is the same at the next import. Or a word, when there is another way
 * for the file: `backup` is one of ours, for `startFrom` or `bringBack`, and `account` only opens in the Bitwarden account it comes from.
 * Refused: `password` when it is locked and the password is missing or wrong, `damaged` when it is not whole or none that Vault knows.
 */
export const readExport = async (file: Bytes, password = ''): Promise<Record<string, Fields> | 'backup' | 'account'> => {
  if (isBackup(file)) return 'backup'
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(file)
    const found = text.trimStart().startsWith('{') ? await fromBitwarden(JSON.parse(text), password) : fromCsv(text).map((fields) => ({ fields }))
    return found === 'account' ? found : await withIds(found)
  } catch (error) {
    throw error instanceof Refused ? error : new Refused('damaged')
  }
}
