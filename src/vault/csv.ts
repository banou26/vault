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
/** How Proton Pass marks an address where the login must not be filled. */
const NEVER = 2
/** Dates, ids and marks that only say something inside the program they come from. */
const LEFT_OUT = [
  'type', 'reprompt', 'archived', 'archiveddate', 'icon', 'created', 'last modified', 'createtime', 'modifytime',
  'httprealm', 'formactionorigin', 'guid', 'timecreated', 'timelastused', 'timepasswordchanged',
]

/** A quote in a cell that does not begin with one is a letter like any other. LastPass on Windows ends its rows with `\r\r\n`. */
const rowsOf = (text: string) => {
  const rows: string[][] = [[]]
  for (const [, quoted, plain, end] of text.trimStart().matchAll(/(?:"([^"]*(?:""[^"]*)*)"|([^,\r\n]*))(,|\r*\n|\r|$)/gy)) {
    rows.at(-1)!.push(quoted?.replaceAll('""', '"') ?? plain!)
    if (!end) break
    if (end !== ',') rows.push([])
  }
  return rows
}

/**
 * Without empty rows. LastPass has no quotes around the note of a login, so that each further line of one looks like a row of its own, and all of them are
 * too short. `width` is how many cells a row has there, and 0 for any other list, where a short row only leaves out empty cells.
 */
const whole = (rows: string[][], width: number) =>
  rows.reduce<string[][]>((all, row) => {
    const last = all.at(-1)
    if (last && last.length < width && last.length + row.length <= width + 1) last.push(`${last.pop()}\n${row.shift()}`, ...row)
    else if (row.some(Boolean)) all.push(row)
    return all
  }, [])

/**
 * Bitwarden puts a bare comma between its addresses, and an address can have one itself. So a comma counts before what looks like another address, and in
 * a host, which has none.
 */
const split = (cell: string) =>
  cell
    .split(/,(?=[\w+.-]+:\/\/|[^\s,/]+\.[a-z]{2,}(?:[:/,]|$))/i)
    .flatMap((piece) => (/^([\w+.-]+:\/\/)?[^/?#]*,/.test(piece) ? piece.split(',') : piece))

const loginOf = (names: string[], row: string[]) => {
  const cells = row.map((value, at) => ({ name: names[at] ?? '', value })).filter(({ value }) => value)
  const cell = (name: string) => cells.find((one) => one.name === name)
  const taken = Object.entries(COLUMNS).map(([field, columns]) => [field, columns.flatMap((name) => cell(name) ?? [])[0]] as const)
  const others = cells.filter((one) => !taken.some(([, used]) => used === one) && ![...ADDRESSES, ...LEFT_OUT].includes(one.name))
  const { favourite, ...fields } = Object.fromEntries(taken.map(([field, used]) => [field, used?.value]))
  // only this column of Proton Pass has the addresses that a person gave a rule of their own
  const all = JSON.parse(cell('autofillurls')?.value ?? '[]') as { url: string, mode: number }[]
  const sites = all.length ? all.filter(({ mode }) => mode !== NEVER).map(({ url }) => url)
    // Proton Pass has a space behind the comma between two, and no address that a browser saved has a space in it
    : cell('url')?.value.split(', ') ?? split(cell('login_uri')?.value ?? '')
  return tidy({
    ...fields,
    favourite: /^(1|true)$/i.test(favourite ?? ''),
    // LastPass has `http://sn` for a note and `http://` for a login without an address
    sites: sites.filter((site) => !/^https?:\/\/(sn)?$/.test(site)),
    never: all.filter(({ mode }) => mode === NEVER).map(({ url }) => url),
    lines: others.map(({ name, value }) => ({ name, value, hidden: !KNOWN.includes(name) })),
  })
}

export const fromCsv = (text: string): Fields[] => {
  const [head = [], ...rows] = rowsOf(text)
  const names = head.map((name) => name.trim().toLowerCase())
  // Dashlane has its notes in a file of their own
  if (!COLUMNS.password.some((name) => names.includes(name)) && names.join() !== 'title,note') throw new Refused('damaged')
  return whole(rows, names.includes('grouping') ? names.length : 0)
    // Firefox keeps the key to its own sync among the logins
    .filter((row) => !row.includes('chrome://FirefoxAccounts'))
    .map((row) => loginOf(names, row))
}
