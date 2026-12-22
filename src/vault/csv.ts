// A list of passwords as CSV (RFC 4180), read by the names in its first row. Any program works that calls its columns like one of these:
// Chrome, Edge, Firefox, Safari, 1Password, LastPass, Dashlane, Proton Pass, Bitwarden and KeePassXC.
import { Refused } from './file'
import type { Fields } from './items'
import { tidy } from './tidy'

/** In lower case. Of several columns for one field the first that is filled in counts, and the others become lines. */
const COLUMNS = {
  name: ['name', 'title'],
  username: ['username', 'login_username', 'email', 'username2', 'username3'],
  password: ['password', 'login_password'],
  code: ['totp', 'login_totp', 'otpauth', 'otpurl', 'otpsecret'],
  notes: ['notes', 'note', 'extra'],
  folder: ['folder', 'collections', 'grouping', 'group', 'category', 'vault', 'tags'],
  favourite: ['favorite', 'fav'],
}
const KNOWN = Object.values(COLUMNS).flat()
const ADDRESSES = ['url', 'login_uri', 'autofillurls']
/** How Proton Pass marks an address where the login must never be filled. */
const NEVER = 2
/** Dates, ids and marks that only say something inside the program they come from. */
const LEFT_OUT = [
  'type', 'reprompt', 'archived', 'archiveddate', 'icon', 'created', 'last modified', 'createtime', 'modifytime',
  'httprealm', 'formactionorigin', 'guid', 'timecreated', 'timelastused', 'timepasswordchanged',
]

/** A quote in a cell that does not begin with one is a letter like any other. LastPass on Windows ends its rows with `\r\r\n`. */
const rowsOf = (text: string) => {
  const rows: string[][] = [[]]
  for (const [, quoted, plain, end] of text.matchAll(/(?:"([^"]*(?:""[^"]*)*)"|([^,\r\n]*))(,|\r*\n|\r|$)/gy)) {
    rows.at(-1)!.push(quoted?.replaceAll('""', '"') ?? plain!)
    if (!end) break
    if (end !== ',') rows.push([])
  }
  return rows
}

/**
 * Drops empty rows, and puts the notes of LastPass together again. The note of a login has no quotes there, so each further line of one begins a row, and
 * all of these are too short. `width` is how many cells a row of LastPass has, and 0 for any other list, where a short row is whole.
 */
const mended = (rows: string[][], width: number) =>
  rows.reduce<string[][]>((all, row) => {
    const last = all.at(-1)
    if (last && last.length < width && last.length + row.length <= width + 1) last.push(`${last.pop()}\n${row.shift()}`, ...row)
    else if (row.some(Boolean)) all.push(row)
    return all
  }, [])

/**
 * The addresses in a cell of Bitwarden, with a bare comma between two. Whoever makes a link to a sign-in page can put commas into the address that gets
 * saved: behind the host, and into a name in front of it. So a cell with an @ stays whole, and what stands behind the first path is not sure to be one.
 */
const split = (cell: string) => {
  const all = cell.includes('@') ? [cell] : cell.split(',')
  const end = all.findIndex((address) => /[^:/][/?#]/.test(address)) + 1 || all.length
  return { sure: all.slice(0, end), unsure: all.slice(end) }
}

const loginOf = (names: string[], row: string[]) => {
  const cells = row.map((value, at) => ({ name: names[at] ?? '', value })).filter(({ value }) => value)
  const cell = (name: string) => cells.find((one) => one.name === name)
  const taken = Object.entries(COLUMNS).map(([field, columns]) => [field, columns.flatMap((name) => cell(name) ?? [])[0]] as const)
  const others = cells.filter((one) => !taken.some(([, used]) => used === one) && ![...ADDRESSES, ...LEFT_OUT].includes(one.name))
  const { favourite, ...fields } = Object.fromEntries(taken.map(([field, used]) => [field, used?.value]))
  // Proton Pass has a comma and a space between two addresses, and no address that a browser saved has a space in it
  const plain = cell('url')?.value.split(', ') ?? []
  // and only this column has those with a rule of their own
  const ruled = JSON.parse(cell('autofillurls')?.value ?? '[]') as { url: string, mode: number }[]
  const { sure, unsure } = split(cell('login_uri')?.value ?? '')
  const sites = [...plain, ...ruled.filter(({ mode }) => mode !== NEVER).map(({ url }) => url), ...sure]
  return tidy({
    ...fields,
    favourite: /^(1|true)$/i.test(favourite ?? ''),
    // LastPass has `http://sn` for a note and `http://` for a login without an address
    sites: sites.filter((site) => !/^https?:\/\/(sn)?$/.test(site)),
    onlyShown: [...ruled.filter(({ mode }) => mode === NEVER).map(({ url }) => url), ...unsure],
    lines: others.map(({ name, value }) => ({ name, value, hidden: !KNOWN.includes(name) })),
  })
}

export const fromCsv = (text: string): Fields[] => {
  const [head = [], ...rows] = rowsOf(text)
  const names = head.map((name) => name.trim().toLowerCase())
  // Dashlane has its notes in a file of their own
  if (!COLUMNS.password.some((name) => names.includes(name)) && names.join() !== 'title,note') throw new Refused('damaged')
  return mended(rows, names.includes('grouping') ? names.length : 0)
    // Firefox keeps the key to its own sync among the logins
    .filter((row) => !row.includes('chrome://FirefoxAccounts'))
    .map((row) => loginOf(names, row))
}
