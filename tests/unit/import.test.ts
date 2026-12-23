// Every file here is made up, in the shape its program writes. Where a shape comes from stands beside it.
import '../weak'

import { readFile } from 'node:fs/promises'

import { expect, test } from 'vitest'

import { toBitwarden } from '../../src/vault/bitwarden'
import { Refused } from '../../src/vault/file'
import { readExport } from '../../src/vault/import'
import type { Fields } from '../../src/vault/items'
import { newId, newLineId, toFields, toLogin } from '../../src/vault/login'
import { computer } from '../fakes'

const bytes = (text: string) => new TextEncoder().encode(text)
const refused = (why: Refused['why']) => expect.objectContaining({ why })
const found = async (file: string) => {
  const all = await readExport(bytes(file))
  if (typeof all === 'string') throw new Error(all)
  return all
}
/** In the order that a vault keeps, without empty lists and the ids of lines. */
const shows = (fields: Fields = {}) => {
  const { sites, lines, ...others } = toLogin(Object.fromEntries(Object.keys(fields).sort().map((name) => [name, fields[name]])))
  return { ...others, ...(sites.length && { sites }), ...(lines.length && { lines: lines.map(({ name, value, hidden }) => ({ name, value, hidden })) }) }
}
const logins = async (file: string) => Object.values(await found(file)).map(shows)
const line = (name: string, value: string, hidden = false) => ({ name, value, hidden })
const device = async (many: Record<string, Fields>) => {
  const one = computer().window()
  await one.create('correct horse battery staple')
  await one.add(many)
  return one
}

// Bitwarden's JSON: libs/common/src/models/export and libs/tools/export-vault-core of github.com/bitwarden/clients

const item = (id: number, more: object) => ({
  passwordHistory: null,
  revisionDate: '2026-12-01T10:00:00.000Z',
  creationDate: '2024-05-01T10:00:00.000Z',
  deletedDate: null,
  archivedDate: null,
  id: `0a1b2c3d-0000-4000-8000-00000000000${id}`,
  organizationId: null,
  folderId: null,
  type: 1,
  reprompt: 0,
  name: `Item ${id}`,
  notes: null,
  favorite: false,
  fields: [],
  collectionIds: null,
  ...more,
})
const WORK = { id: '7f000000-0000-4000-8000-000000000001', name: 'Work/Mail' }
const PASSKEY = {
  credentialId: '5b1f6c1e-0000-4000-8000-0000000000aa',
  keyType: 'public-key',
  keyAlgorithm: 'ECDSA',
  keyCurve: 'P-256',
  keyValue: 'MIGHAgEAMBMGByqGSM49',
  rpId: 'shop.example',
  userHandle: 'bWU',
  userName: 'me',
  counter: '0',
  rpName: 'Shop',
  userDisplayName: 'Me',
  discoverable: 'true',
  creationDate: '2026-01-01T10:00:00.000Z',
}
// addresses and fields in the order that a vault keeps: by the alphabet, and what is no site after the sites
const LOGIN = {
  uris: [
    { match: null, uri: 'androidapp://example.shop' },
    { match: null, uri: 'pay.shop.example' },
    { match: null, uri: 'https://shop.example/login?from=a,b' },
    { match: 3, uri: 'https://www.shop.example' },
    { match: 5, uri: 'https://forum.example' },
    { match: 4, uri: 'https?://[a-z]+\\.shop\\.example/' },
    { match: null, uri: 'no address' },
  ],
  username: 'me@shop.example',
  password: ' with spaces ',
  totp: 'otpauth://totp/Shop:me?secret=GEZDGNBVGY3TQOJQ&issuer=Shop',
  httpAuthenticationEnabled: true,
  fido2Credentials: [PASSKEY],
}
const HISTORY = [{ lastUsedDate: '2026-06-01T10:00:00.000Z', password: 'the one before' }]
const SHOP = item(1, {
  name: 'Shop',
  notes: 'first line\nsecond line',
  folderId: WORK.id,
  favorite: true,
  reprompt: 1,
  passwordHistory: HISTORY,
  fields: [
    { name: 'Customer', value: '1234', type: 0, linkedId: null },
    { name: 'Newsletter', value: 'false', type: 2, linkedId: null },
    { name: 'PIN', value: '0042', type: 1, linkedId: null },
    { name: 'login_field', value: null, type: 3, linkedId: 100 },
  ],
  login: LOGIN,
})
const NOTE = item(2, { type: 2, name: 'Router', notes: 'below the stairs', secureNote: { type: 0 } })
const PARTS = { cardholderName: 'A Person', brand: 'Visa', number: '4242424242424242', expMonth: '4', expYear: '2030', code: '123' }
const CARD = item(3, {
  type: 3,
  name: 'Card',
  fields: [{ name: 'Number', value: 'of the bank', type: 0, linkedId: null }],
  card: PARTS,
})
const PERSON = item(4, {
  type: 4,
  name: 'Me',
  identity: { firstName: 'A', lastName: 'Person', address1: 'Some street 1', address2: null, ssn: '000-00-0000', username: 'me' },
})
const KEY = item(5, {
  type: 5,
  name: 'Server',
  sshKey: { privateKey: '-----BEGIN\nmade up\n-----END', publicKey: 'ssh-ed25519 AAAA', keyFingerprint: 'SHA256:made/up' },
})
const PLAIN = JSON.stringify({ encrypted: false, folders: [WORK], items: [SHOP, NOTE, CARD, PERSON, KEY] }, null, 2)

test('everything in a file of Bitwarden comes in', async () => {
  const all = await found(PLAIN)
  expect(shows(all[SHOP.id])).toEqual({
    name: 'Shop',
    username: 'me@shop.example',
    password: ' with spaces ',
    code: 'otpauth://totp/Shop:me?secret=GEZDGNBVGY3TQOJQ&issuer=Shop',
    sites: ['androidapp://example.shop', 'https://pay.shop.example', 'https://shop.example/login?from=a,b', 'https://www.shop.example'],
    notes: 'first line\nsecond line',
    folder: 'Work/Mail',
    favourite: true,
    // what is no address, and one where the login must never be filled
    lines: [
      line('Customer', '1234'),
      line('Newsletter', 'false'),
      line('PIN', '0042', true),
      line('Website', 'https://forum.example'),
      line('Website', 'https?://[a-z]+\\.shop\\.example/'),
      line('Website', 'no address'),
    ],
    [`passkey ${PASSKEY.credentialId}`]: PASSKEY,
    bitwarden: {
      reprompt: 1,
      passwordHistory: HISTORY,
      login: { httpAuthenticationEnabled: true },
      rules: LOGIN.uris.filter(({ match }) => match),
      fields: [{ name: 'Newsletter', type: 2 }, { name: 'login_field', type: 3, linkedId: 100 }],
    },
  })
  expect(all[NOTE.id], 'and what says nothing stays out').toEqual({ name: 'Router', notes: 'below the stairs' })
  expect(shows(all[CARD.id]).lines).toEqual([
    line('Brand', 'Visa'),
    line('Cardholder name', 'A Person'),
    line('Security code', '123', true),
    line('Expiry month', '4'),
    line('Expiry year', '2030'),
    line('Number', '4242424242424242', true),
    line('Number', 'of the bank'),
  ])
  expect(shows(all[PERSON.id]).lines).toEqual([
    line('Address 1', 'Some street 1'),
    line('First name', 'A'),
    line('Last name', 'Person'),
    line('SSN', '000-00-0000', true),
    line('Username', 'me'),
  ])
  expect(shows(all[KEY.id]).lines).toEqual([
    line('Key fingerprint', 'SHA256:made/up'),
    line('Private key', '-----BEGIN\nmade up\n-----END', true),
    line('Public key', 'ssh-ed25519 AAAA'),
  ])
})

test('a file of a family has shared folders, and one made by hand can lack ids and names', async () => {
  const shared = { id: 'c0000000-0000-4000-8000-000000000001', organizationId: 'a0000000-0000-4000-8000-000000000001', name: 'Home', externalId: null }
  const own = { ...item(1, { login: { username: 'me', password: 'one' } }), collectionIds: [shared.id], organizationId: shared.organizationId }
  const file = JSON.stringify({ encrypted: false, collections: [shared], items: [own] })
  expect(await logins(file)).toEqual([{ name: 'Item 1', username: 'me', password: 'one', folder: 'Home' }])
  const bare = [{ type: 1, login: { uris: [{ uri: 'www.shöp.example:8443/login' }], password: 'one' } }, { type: 1, login: { username: 'me', password: 'two' } }]
  expect((await logins(JSON.stringify({ items: bare }))).map(({ name }) => name)).toEqual(['shöp.example:8443', 'me'])
})

test('a file that Vault cannot take says what it is', async () => {
  const own = new Uint8Array(await readFile(new URL('../../docs/example.vault', import.meta.url)))
  expect(await readExport(own)).toBe('backup')
  expect(await readExport(bytes('{"format":2,"vault":"a newer one"}\nlocked'))).toBe('backup')
  const restricted = { encrypted: true, encKeyValidation_DO_NOT_EDIT: '2.a|b|c', folders: [], items: [{ ...SHOP, name: '2.a|b|c' }] }
  expect(await readExport(bytes(JSON.stringify(restricted)))).toBe('account')
  const others = {
    'nothing': '',
    'a letter': 'Dear shop,\nplease, send me "two".\n',
    'a list of people': 'Name,Email,Phone\nA Person,a@bank.example,1234\n',
    'JSON of another program': '{"version":1,"services":[]}',
    // libs/importer/src/importers/enpass and psono of github.com/bitwarden/clients
    'JSON of Enpass': '{"folders":[],"items":[{"title":"Bank","category":"login","fields":[{"label":"Password","type":"password","value":"pw"}]}]}',
    'JSON of Psono': '{"folders":[],"items":[{"type":"website_password","name":"Bank","website_password_password":"pw"}]}',
    'half a file': PLAIN.slice(0, -100),
  }
  for (const [what, text] of Object.entries(others)) await expect(readExport(bytes(text)), what).rejects.toThrow(refused('damaged'))
  const latin = Uint8Array.from('url,username,password\nhttps://shop.example,me,café', (letter) => letter.charCodeAt(0))
  await expect(readExport(latin), 'another alphabet would change a password').rejects.toThrow(refused('damaged'))
})

// CSV

const OTP = 'otpauth://totp/Shop:me?secret=GEZDGNBVGY3TQOJQ'
const LOGIN_ROW = { name: 'Shop', sites: ['https://shop.example'], username: 'me', password: 'pw' }
const NOTE_ROW = { name: 'Router', notes: 'below the stairs' }

/** How a program ends its rows, the rows, and what is in them. */
const CSV: Record<string, [end: string, rows: string[], inside: Fields[]]> = {
  // components/password_manager/core/browser/export of Chromium, on Windows. The byte order mark comes from an editor that saved it again
  'Chrome and Edge': [
    '\r\n',
    [
      '\uFEFFname,url,username,password,note',
      'shop.example,https://shop.example/login,me,"a,""b""","one\r\ntwo, three"',
      ',android://aGFzaA==@example.shop/,me,pw,',
      '',
    ],
    [
      { name: 'shop.example', sites: ['https://shop.example/login'], username: 'me', password: 'a,"b"', notes: 'one\r\ntwo, three' },
      { name: 'example.shop', sites: ['android://aGFzaA==@example.shop/'], username: 'me', password: 'pw' },
    ],
  ],
  // toolkit/components/passwordmgr/LoginExport.sys.mjs of Firefox
  'Firefox': [
    '\r\n',
    [
      '"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"',
      '"https://www.shop.example","me","pw",,"https://www.shop.example","{0d0d0d0d-0000-4000-8000-000000000000}","1743265493999","1743265493999","1743265493999"',
      '"chrome://FirefoxAccounts","abc","{""version"":1}","Firefox Accounts credentials",,"{0d0d0d0d-0000-4000-8000-000000000001}","1","1","1"',
    ],
    [{ ...LOGIN_ROW, name: 'shop.example', sites: ['https://www.shop.example'] }],
  ],
  // packages/pass/lib/import/providers/safari of github.com/ProtonMail/WebClients
  'Safari': [
    '\n',
    ['Title,URL,Username,Password,Notes,OTPAuth', `shop.example (me),https://shop.example,me,pw,,${OTP}`, ''],
    [{ ...LOGIN_ROW, name: 'shop.example (me)', code: OTP }],
  ],
  // support.1password.com/export, and a sample in core/client/src/transfer/import of github.com/aliasvault/aliasvault
  '1Password': [
    '\n',
    [
      'Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes',
      `Shop,https://shop.example,me,pw,${OTP},true,false,home;food,a note`,
      'Shop,https://shop.example,you,pw,,false,true,,',
      '',
    ],
    [{ ...LOGIN_ROW, code: OTP, favourite: true, folder: 'home;food', notes: 'a note' }, { ...LOGIN_ROW, username: 'you' }],
  ],
  // libs/importer/src/importers/lastpass of github.com/bitwarden/clients. On Windows its rows end like this
  'LastPass': [
    '\r\r\n',
    [
      'url,username,password,totp,extra,name,grouping,fav',
      'https://shop.example,me,pw,GEZDGNBVGY3TQOJQ,,Shop,Home,1',
      'http://sn,,,,"NoteType:Wi-Fi Password\nSSID:home",Router,,0',
      'http://,me,pw,,,No address,,0',
    ],
    [
      { ...LOGIN_ROW, code: 'GEZDGNBVGY3TQOJQ', folder: 'Home', favourite: true },
      { name: 'Router', notes: 'NoteType:Wi-Fi Password\nSSID:home' },
      { name: 'No address', username: 'me', password: 'pw' },
    ],
  ],
  // packages/pass/lib/import/providers/lastpass/mocks of github.com/ProtonMail/WebClients: the note of a login has no quotes
  'LastPass, with notes of several lines': [
    '\n',
    [
      'url,username,password,totp,extra,name,grouping,fav',
      'https://shop.example,me,pw,,first line',
      '',
      'a "third" line,Shop,Home,1',
      'http://sn,,,,"first line',
      'second, line",Router,,0',
      ',,,,first line',
      'second line,Door,,0',
      'https://cut.off,me,pw',
      'https://shop.example,you,pw,,,Shop,,0',
      '',
    ],
    [
      { ...LOGIN_ROW, notes: 'first line\n\na "third" line', folder: 'Home', favourite: true },
      { name: 'Router', notes: 'first line\nsecond, line' },
      { name: 'Door', notes: 'first line\nsecond line' },
      { name: 'cut.off', sites: ['https://cut.off'], username: 'me', password: 'pw' },
      { ...LOGIN_ROW, username: 'you' },
    ],
  ],
  // bitwarden.com/help/condition-bitwarden-import has such a row in its sample
  'a person, where a row leaves out its empty cells': ['\n', ['name,username,password,url,notes', 'Shop,me,pw', 'Door,,1234'], [
    { name: 'Shop', username: 'me', password: 'pw' },
    { name: 'Door', password: '1234' },
  ]],
  // libs/importer/src/importers/dashlane of github.com/bitwarden/clients
  'Dashlane': [
    '\n',
    [
      'username,username2,username3,title,password,note,url,category,otpUrl',
      `me,me@shop.example,,Shop,pw,,shop.example,Home,${OTP}`,
      ',,,"with a , and a """,pw,,,,',
    ],
    [{ ...LOGIN_ROW, folder: 'Home', code: OTP, lines: [line('username2', 'me@shop.example')] }, { name: 'with a , and a "', password: 'pw' }],
  ],
  'Dashlane, its notes': ['\n', ['title,note', 'Router,below the stairs'], [NOTE_ROW]],
  // packages/pass/lib/export/csv.ts of github.com/ProtonMail/WebClients, which only lately has the column autofillUrls
  'Proton Pass': [
    '\n',
    [
      'type,name,url,autofillUrls,email,username,password,note,totp,createTime,modifyTime,vault',
      'login,Shop,https://a.example/,"[{""url"":""https://a.example/"",""mode"":0},{""url"":""https://b.example/"",""mode"":1},{""url"":""https://c.example/"",""mode"":2}]"'
      + ',me,,pw,,,1795031204,1795031204,Home',
    ],
    [{ ...LOGIN_ROW, sites: ['https://a.example/', 'https://b.example/'], folder: 'Home', lines: [line('Website', 'https://c.example/')] }],
  ],
  'Proton Pass, older': [
    '\r\n',
    [
      'type,name,url,email,username,password,note,totp,createTime,modifyTime,vault',
      'login,Shop,"https://a.example/1,2, https://b.example/",me@shop.example,me,pw,,,1707735320,1707735349,Home',
      'note,Router,,,,,below the stairs,,1706621831,1707735222,Home',
    ],
    [
      { ...LOGIN_ROW, sites: ['https://a.example/1,2', 'https://b.example/'], folder: 'Home', lines: [line('email', 'me@shop.example')] },
      { ...NOTE_ROW, folder: 'Home' },
    ],
  ],
  // libs/tools/export-vault-core/src/services of github.com/bitwarden/clients
  'Bitwarden': [
    '\r\n',
    [
      'folder,favorite,type,name,notes,fields,reprompt,archivedDate,login_uri,login_username,login_password,login_totp',
      `Home,1,login,Shop,,"Customer: 1234\nPIN: 0042",1,,"https://a.example/,b.example,https://c.example:8443/",me,pw,${OTP}`,
      ',,note,Router,below the stairs,,0,,,,,',
    ],
    [
      {
        ...LOGIN_ROW,
        sites: ['https://a.example/'],
        code: OTP,
        folder: 'Home',
        favourite: true,
        lines: [line('fields', 'Customer: 1234\nPIN: 0042', true), line('Website', 'b.example'), line('Website', 'https://c.example:8443/')],
      },
      NOTE_ROW,
    ],
  ],
  'Bitwarden, for an organization': [
    '\r\n',
    [
      'collections,type,name,notes,fields,reprompt,archivedDate,login_uri,login_username,login_password,login_totp',
      '"Home,Money",login,Shop,,,0,,https://shop.example,me,pw,',
    ],
    [{ ...LOGIN_ROW, folder: 'Home,Money' }],
  ],
  // src/format/CsvExporter.cpp of github.com/keepassxreboot/keepassxc
  'KeePassXC': [
    '\n',
    [
      '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"',
      `"Root/Home","Shop","me","pw","https://shop.example","","${OTP}","42","2026-11-20T10:10:43Z","2026-11-20T10:09:59Z"`,
      '',
    ],
    [{ ...LOGIN_ROW, code: OTP, folder: 'Root/Home' }],
  ],
}

for (const [program, [end, rows, inside]] of Object.entries(CSV)) {
  test(`the list of ${program}`, async () => expect(await logins(rows.join(end))).toEqual(inside))
}

test('what stands in a column or an address that nobody knows is kept as a line', async () => {
  expect(await logins('name,password,url,Security Question,\nShop,pw,"https://sh op.example",First pet?,beyond\n')).toEqual([
    { name: 'Shop', password: 'pw', lines: [line('', 'beyond', true), line('security question', 'First pet?', true), line('Website', 'https://sh op.example')] },
  ])
})

test('nobody can bring a login to another site with a comma in a link', async () => {
  const read = async (column: string, cell: string) => {
    const { sites, lines } = toLogin(Object.values(await found(`${column},username,password\n"${cell}",me,pw`))[0]!)
    return [sites, lines.map(({ value }) => value)]
  }
  for (const [address, before] of [
    ['https://bank.example/login?from=,https://other.example', 'https://bank.example/login?from='],
    ['https://bank.example/,https://other.example', 'https://bank.example/'],
    ['https://bank.example#,https://other.example', 'https://bank.example#'],
  ] as const) {
    expect(await read('url', address)).toEqual([[address], []])
    expect(await read('login_uri', address)).toEqual([[before], ['https://other.example']])
  }
  const named = 'https://other.example,x@bank.example/login'
  for (const column of ['url', 'login_uri']) expect(await read(column, named), 'the host is behind the name').toEqual([[named], []])
  expect(await read('login_uri', 'androidapp://example.nas,192.168.1.10,nas:8080,https://nas.example/,b.example'), 'a host has no comma').toEqual([
    ['androidapp://example.nas', 'https://192.168.1.10', 'https://nas:8080', 'https://nas.example/'],
    ['b.example'],
  ])
})

test('an address can have another one inside', async () => {
  const link = 'shop.example/login?next=https://shop.example/'
  expect(await logins(`url,username,password\n${link},me,pw`)).toEqual([{ name: 'shop.example', username: 'me', password: 'pw', sites: [`https://${link}`] }])
})

test('an address is one in every browser or in none', async () => {
  // Chrome takes the first two, Safari and Node the second, all of them take the third for the host `shop`, and none takes the last
  for (const address of ['https://sh op.example', 'https://.*\\.shop\\.example/.*', 'https://shop\\.example/.*', 'https://shop.example:99999']) {
    expect(await logins(`url,username,password\n${address},me,pw`)).toEqual([{ name: 'me', username: 'me', password: 'pw', lines: [line('Website', address)] }])
  }
})

test('a quote that nobody closed or doubled loses no letter', async () => {
  const [head] = CSV.LastPass![1]
  expect(await logins([head, 'https://shop.example,me,p"w,,"a" b,Shop,,0', 'https://shop.example,you,"open,,,Shop,,0'].join('\n'))).toEqual([
    { ...LOGIN_ROW, password: 'p"w', notes: '"a" b' },
    { ...LOGIN_ROW, username: 'you', password: '"open' },
  ])
})

// importing twice

const rows = (...all: string[]) => ['name,url,username,password', ...all].join('\n')
const [FIRST, SECOND, BANK] = ['Shop,https://shop.example,me,one', 'Shop,https://shop.example,me,two', 'Bank,https://bank.example,me,three'] as const

test('a login is found again, and two with one site and username stay two', async () => {
  const all = await found(rows(FIRST, SECOND, BANK))
  const [, , bank] = Object.keys(all)
  expect(Object.values(all).map(({ password }) => password)).toEqual(['one', 'two', 'three'])
  const ids = ['a4d0cf717edaa673', '00f0a166b90fb3ca', '532e1d4fa16e897d']
  expect(Object.keys(all), 'the same in every later version, or an import would double each login').toEqual(ids)
  expect(await found(rows(BANK, SECOND, FIRST)), 'in any order').toEqual(all)
  expect(Object.keys(await found(rows(BANK.replace('three', 'new')))), 'with a new password').toEqual([bank])
  expect(Object.keys(await found(rows(BANK, BANK))), 'the same row twice is one login').toEqual([bank])
})

test('importing again changes nothing, and a week later only what is new comes in', async () => {
  const [bank] = Object.keys(await found(rows(BANK)))
  for (const [file, id, later] of [
    [PLAIN, SHOP.id, PLAIN.replace(LOGIN.password, 'new')],
    [rows(FIRST, SECOND, BANK), bank!, rows(FIRST, SECOND, BANK.replace('three', 'new'))],
  ] as const) {
    const one = await device(await found(file))
    await one.set(id, { password: 'changed here', name: 'Mine' })
    const before = await one.backup()
    await one.add(await found(file))
    expect(await one.backup()).toBe(before)
    await one.add(await found(later))
    expect((await one.list()).find((login) => login.id === id)!.fields).toMatchObject({ name: 'Mine', password: 'new' })
  }
})

test('a line and a part of a card are found again, whatever came or went beside them', async () => {
  const bank = (...lines: [name: string, value: string][]) => item(1, { fields: lines.map(([name, value]) => ({ name, value, type: 0, linkedId: null })) })
  const file = (...items: object[]) => found(JSON.stringify({ items }))
  const card = (more: object) => ({ ...CARD, fields: [], card: { number: '4242', ...more } })
  const one = await device(await file(bank(['Code', 'first'], ['Code', 'second'], ['PIN', '1111']), card({})))
  const [login] = await one.list()
  const pin = Object.keys(login!.fields).find((name) => name.startsWith('line') && name.endsWith('PIN'))!
  await one.set(login!.id, { [pin]: line('PIN', '2222'), [`line ${newLineId()}`]: line('A line of mine', 'x') })
  await one.add(await file(bank(['Code', 'first'], ['Code', 'second'], ['Customer', '77'], ['PIN', '1111']), card({ brand: 'Visa' })))
  await one.add(await file(bank(['Code', 'first'], ['Customer', '78']), card({ number: '5555' })))
  const [before, after] = (await one.list()).map(({ fields }) => shows(fields).lines)
  expect(before).toEqual([line('Code', 'first'), line('Customer', '78'), line('PIN', '2222'), line('Code', 'second'), line('A line of mine', 'x')])
  expect(after).toEqual([line('Brand', 'Visa'), line('Number', '5555', true)])
  expect((await out(one)).items[1]).toMatchObject({ type: 3, card: { brand: 'Visa', number: '5555' }, fields: [] })
})

// and back out

type Item = Record<string, unknown> & { id: string }
const out = async (one: Awaited<ReturnType<typeof device>>): Promise<{ folders: { id: string, name: string }[], items: Item[] }> =>
  JSON.parse(toBitwarden(await one.list()))

test('what came from Bitwarden goes back as it was', async () => {
  const one = await device(await found(PLAIN))
  const { folders, items } = await out(one)
  expect(folders).toEqual([{ id: expect.stringMatching(/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/), name: WORK.name }])
  const says = (item: object) => JSON.parse(JSON.stringify(item, (_, value) => (value === null || value === 0 || value?.length === 0 ? undefined : value)))
  for (const before of [SHOP, NOTE, CARD, PERSON, KEY]) {
    const { creationDate: _, revisionDate: __, ...rest } = before
    const uris = LOGIN.uris.map(({ uri, match }) => ({ uri: uri.replace(/^pay/, 'https://pay'), match }))
    const expected = { ...rest, folderId: rest.folderId && folders[0]!.id, ...(before === SHOP && { login: { ...LOGIN, uris } }) }
    expect(says(items.find(({ id }) => id === before.id)!)).toEqual(says(expected))
  }
  expect(await found(toBitwarden(await one.list())), 'and in again').toEqual(await found(PLAIN))
})

test('what was made or changed here goes out whole', async () => {
  const one = await device(await found(PLAIN))
  const lines = [line('Website', 'of my own'), line('PIN', '1', true)].map((line, at) => ({ id: `${at}`, ...line }))
  const [own, gone] = [newId(), newId()]
  await one.set(own, toFields({ name: 'Own', username: 'me', sites: ['https://own.example'], lines }))
  await one.set(gone, { name: 'Gone', password: 'old' })
  await one.remove(gone)
  await one.set(CARD.id, { 'line 0 brand': null, 'line 0 expYear': line('Valid until', '2034') })
  await one.set(PERSON.id, { password: 'a login now' })
  await one.set(SHOP.id, { 'line 00 Newsletter': line('Newsletter', 'on Fridays') })
  await one.set(KEY.id, { 'line 0 privateKey': null })
  const items = Object.fromEntries((await out(one)).items.map((item) => [item.id, item]))
  expect(items[gone]).toBeUndefined()
  expect(items[own]).toMatchObject({
    type: 1,
    fields: [{ name: 'Website', value: 'of my own', type: 0 }, { name: 'PIN', value: '1', type: 1 }],
    login: { username: 'me', password: null, uris: [{ uri: 'https://own.example', match: null }] },
  })
  const { brand: _, ...others } = PARTS
  expect(items[CARD.id]).toMatchObject({ type: 3, card: { ...others, expYear: '2034' }, fields: [{ name: 'Number', value: 'of the bank', type: 0 }] })
  expect(items[CARD.id]!.card).not.toHaveProperty('brand')
  expect(items[SHOP.id]!.fields).toContainEqual({ name: 'Newsletter', value: 'on Fridays', type: 0 })
  expect(items[PERSON.id]).toMatchObject({ type: 1, login: { password: 'a login now' } })
  expect(items[PERSON.id]!.fields).toHaveLength(5)
  expect(items[KEY.id]).toMatchObject({ type: 2, fields: [{ name: 'Key fingerprint', type: 0 }, { name: 'Public key', value: 'ssh-ed25519 AAAA', type: 0 }] })
})
