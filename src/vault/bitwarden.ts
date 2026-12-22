// Bitwarden's JSON export, as libs/common/src/models/export of https://github.com/bitwarden/clients has it.
import { argon2idAsync } from '@noble/hashes/argon2.js'

import { type Bytes, encode, join, Refused } from './file'
import type { Fields } from './items'
import { isLogin, type Line, several, toLogin } from './login'
import { ADDRESS, filled, hostOf, tidy } from './tidy'

type Field = { name?: string | null, value?: string | null, type: number, linkedId?: number | null }
type Uri = { uri?: string | null, match?: number | null }
type Item = {
  id?: string | null
  type: number
  name?: string | null
  notes?: string | null
  favorite?: boolean
  folderId?: string | null
  collectionIds?: string[] | null
  fields?: Field[] | null
  login?: {
    username?: string | null
    password?: string | null
    totp?: string | null
    uris?: Uri[] | null
    fido2Credentials?: { credentialId: string }[] | null
  } | null
}
type Group = { id: string, name: string }
type Locked = {
  passwordProtected: true
  salt: string
  kdfType: number
  kdfIterations: number
  kdfMemory?: number
  kdfParallelism?: number
  encKeyValidation_DO_NOT_EDIT: string
  data: string
}
type Plain = { passwordProtected?: false, encrypted?: boolean, folders?: Group[], collections?: Group[], items: Item[] }

/** What has no place in a login of ours and goes back out. `kind` is that of a card, an identity or a key, whose parts became lines. */
type Kept = { kind?: string, type?: number, rules?: Uri[], fields?: Field[], login?: object }
/** The id of such a line is this and the name of the part. No other line begins so. */
const PART = '0 '

const [LOGIN, NOTE] = [1, 2]
const [TEXT, HIDDEN, CHECKBOX, LINKED] = [0, 1, 2, 3]
/** The rule of an address where the login must never be filled. */
const NEVER = 5

/** Ids and dates that a new account makes anew, and the key that locked an item there. */
const LEFT_OUT = ['id', 'organizationId', 'key', 'creationDate', 'revisionDate', 'secureNote']
const SECRET = ['number', 'code', 'ssn', 'passportNumber', 'licenseNumber', 'privateKey', 'accountNumber', 'pin', 'nationalIdentificationNumber']
const LABELS: Record<string, string> = { code: 'Security code', expMonth: 'Expiry month', expYear: 'Expiry year', ssn: 'SSN', pin: 'PIN', iban: 'IBAN' }
/** `firstName` becomes `First name`. */
const labelOf = (part: string) =>
  LABELS[part] ?? part.replace(/[A-Z]|\d+/g, (found) => ` ${found.toLowerCase()}`).replace(/^./, (letter) => letter.toUpperCase())

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))

const stretch = async ({ kdfType, kdfIterations, kdfMemory, kdfParallelism, ...file }: Locked, password: string): Promise<Bytes> => {
  const salt = encode(file.salt)
  if (kdfType === 0) {
    const key = await crypto.subtle.importKey('raw', encode(password), 'PBKDF2', false, ['deriveBits'])
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: kdfIterations }, key, 256))
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', salt))
  // the page goes on meanwhile: the file has the numbers, and the largest that Bitwarden allows take minutes
  return new Uint8Array(await argon2idAsync(encode(password), hash, { m: kdfMemory! * 1024, t: kdfIterations, p: kdfParallelism!, dkLen: 32 }))
}

const unlock = async (file: Locked, password: string) => {
  if (!password) throw new Refused('password')
  const main = await crypto.subtle.importKey('raw', await stretch(file, password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  // the second half of HKDF (RFC 5869, "expand") without the first
  const [aes, mac] = await Promise.all(['enc', 'mac'].map((part) => crypto.subtle.sign('HMAC', main, encode(`${part}\x01`))))
  const [cipher, seal] = [
    await crypto.subtle.importKey('raw', aes!, 'AES-CBC', false, ['decrypt']),
    await crypto.subtle.importKey('raw', mac!, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']),
  ]
  const open = async (locked: string, why: Refused['why']) => {
    const [iv, text, tag] = locked.replace(/^2\./, '').split('|').map(fromBase64) as [Bytes, Bytes, Bytes]
    if (!(await crypto.subtle.verify('HMAC', seal, tag, join(iv, text)))) throw new Refused(why)
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, cipher, text))
  }
  await open(file.encKeyValidation_DO_NOT_EDIT, 'password')
  return JSON.parse(await open(file.data, 'damaged')) as Plain
}

const fromItem = (item: Item, groups: Map<string | undefined, string>): Fields => {
  const { type, name, notes, favorite, folderId, collectionIds, fields, login, ...others } = item
  const { username, password, totp, uris, fido2Credentials, ...settings } = login ?? {}
  const more = Object.entries(filled(others)).filter(([name]) => !LEFT_OUT.includes(name))
  // what is neither a login nor a note is one object of texts, named after its kind
  const [kind, parts] = (type > NOTE && more.find(([, value]) => typeof value === 'object' && !Array.isArray(value))) || []
  const kept = filled({
    ...Object.fromEntries(more.filter(([name]) => name !== kind)),
    ...(kind && { kind, type }),
    login: filled(settings),
    rules: uris?.filter(({ match }) => typeof match === 'number'),
    fields: fields?.filter(({ type }) => type === CHECKBOX || type === LINKED).map(({ name, type, linkedId }) => filled({ name, type, linkedId })),
  })
  return {
    ...tidy({
      name,
      username,
      password,
      code: totp,
      sites: uris?.filter(({ match }) => match !== NEVER).map(({ uri }) => uri ?? ''),
      onlyShown: uris?.filter(({ match }) => match === NEVER).map(({ uri }) => uri ?? ''),
      notes,
      folder: groups.get(folderId ?? collectionIds?.[0]),
      favourite: favorite,
      lines: (fields ?? [])
        .filter(({ type }) => type !== LINKED)
        .map(({ name, value, type }) => ({ name: name ?? '', value: value ?? '', hidden: type === HIDDEN })),
    }),
    ...Object.fromEntries(
      Object.entries(filled(parts ?? {})).map(([part, value]) => {
        const line = { name: labelOf(part), value: String(value), hidden: SECRET.includes(part) }
        return [`line ${PART}${part}`, line]
      }),
    ),
    ...Object.fromEntries((fido2Credentials ?? []).map((passkey) => [`passkey ${passkey.credentialId}`, passkey])),
    ...filled({ bitwarden: kept }),
  }
}

/** `account` is a file that only opens in the Bitwarden account it comes from. */
export const fromBitwarden = async (file: Plain | Locked, password: string) => {
  const { encrypted, folders, collections, items } = file.passwordProtected ? await unlock(file, password) : file
  if (encrypted) return 'account'
  // Enpass and Psono have a list of this name too, and no number there
  if (!items.every(({ type }) => typeof type === 'number')) throw new Refused('damaged')
  const groups = new Map([...(folders ?? []), ...(collections ?? [])].map(({ id, name }) => [id as string | undefined, name]))
  return items.map((item) => ({ id: item.id, fields: fromItem(item, groups) }))
}

const toItem = (id: string, all: Fields, folderId?: string) => {
  const { kind, type, rules = [], fields = [], login: settings, ...others } = (all.bitwarden ?? {}) as Kept
  const { sites, lines, ...login } = toLogin(all)
  const isPart = ({ id }: Line) => id.startsWith(PART)
  const parts = Object.fromEntries(lines.filter(isPart).map(({ id, value }) => [id.slice(PART.length), value]))
  // Bitwarden refuses a whole file for one key without its private half
  const isWhole = kind && !isLogin(all) && (kind !== 'sshKey' || parts.privateKey)
  const ruleOf = (address: string) => rules.find(({ uri }) => address === uri || address === `https://${uri}`)?.match ?? null
  const isAddress = ({ id, value }: Line) => isLogin(all) && id.startsWith(ADDRESS) && (!hostOf(value) || ruleOf(value) === NEVER)
  const uris = [...sites, ...lines.filter(isAddress).map(({ value }) => value)]
  const rest = lines.filter((line) => !isAddress(line) && !(isWhole && isPart(line)))
  return {
    ...others,
    id,
    folderId: folderId ?? null,
    name: login.name ?? '',
    notes: login.notes ?? null,
    favorite: !!login.favourite,
    fields: [
      ...rest.map(({ name, value, hidden }) => {
        // one with any other text would show nothing there
        const isCheckbox = /^(true|false)$/.test(value) && fields.some((field) => field.type === CHECKBOX && (field.name ?? '') === name)
        return { name, value, type: hidden ? HIDDEN : isCheckbox ? CHECKBOX : TEXT }
      }),
      ...fields.filter(({ type }) => type === LINKED),
    ],
    ...(isWhole ? { type, [kind]: parts }
      : isLogin(all) ? {
        type: LOGIN,
        login: {
          ...settings,
          username: login.username ?? null,
          password: login.password ?? null,
          totp: login.code ?? null,
          uris: uris.map((uri) => ({ uri, match: ruleOf(uri) })),
          fido2Credentials: several(all, 'passkey').map(([, passkey]) => passkey),
        },
      }
      : { type: NOTE, secureNote: { type: 0 } }),
  }
}

/** The whole vault in Bitwarden's own form, not locked. Takes the `list` of a device. */
export const toBitwarden = (list: { id: string, deleted: boolean, fields: Fields }[]) => {
  const items = list.filter(({ deleted }) => !deleted)
  // Bitwarden's server refuses the whole file when the id of a folder is no UUID
  const folders = new Map([...new Set(items.flatMap(({ fields }) => (fields.folder as string) || []))].map((name) => [name, crypto.randomUUID()]))
  return JSON.stringify({
    encrypted: false,
    folders: [...folders].map(([name, id]) => ({ id, name })),
    items: items.map(({ id, fields }) => toItem(id, fields, folders.get(fields.folder as string))),
  }, null, 2)
}
