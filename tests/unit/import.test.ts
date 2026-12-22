// Every file here is made up, in the shape its program writes. Where a shape comes from stands beside it.
import { argon2Sync, createCipheriv, createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { expect, test } from 'vitest'

import { toBitwarden } from '../../src/vault/bitwarden'
import { Refused } from '../../src/vault/file'
import { readExport } from '../../src/vault/import'
import type { Fields } from '../../src/vault/items'
import { newLineId, toFields, toLogin } from '../../src/vault/login'
import { computer } from '../fakes'

const bytes = (text: string) => new TextEncoder().encode(text)
const refused = (why: Refused['why']) => new Refused(why)
const found = async (file: string, password?: string) => {
  const all = await readExport(bytes(file), password)
  if (typeof all === 'string') throw new Error(all)
  return all
}
/** Without empty lists and the ids of lines. */
const shows = (fields: Fields = {}) => {
  const { sites, lines, ...others } = toLogin(fields)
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
const LOGIN = {
  // in the order of the alphabet, which is the one that a vault keeps
  uris: [
    { match: null, uri: 'androidapp://example.shop' },
    { match: null, uri: 'pay.shop.example' },
    { match: null, uri: 'https://shop.example/login?from=a,b' },
    { match: 3, uri: 'https://www.shop.example' },
    { match: 4, uri: '^https://[a-z]+\\.shop\\.example/' },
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
    { name: 'PIN', value: '0042', type: 1, linkedId: null },
    { name: 'Newsletter', value: 'false', type: 2, linkedId: null },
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
    lines: [line('Customer', '1234'), line('PIN', '0042', true), line('Newsletter', 'false'), line('Website', '^https://[a-z]+\\.shop\\.example/')],
    [`passkey ${PASSKEY.credentialId}`]: PASSKEY,
    bitwarden: {
      reprompt: 1,
      passwordHistory: HISTORY,
      login: { httpAuthenticationEnabled: true },
      rules: [{ match: 3, uri: 'https://www.shop.example' }, { match: 4, uri: '^https://[a-z]+\\.shop\\.example/' }],
      fields: [{ name: 'Newsletter', type: 2 }, { name: 'login_field', type: 3, linkedId: 100 }],
    },
  })
  expect(all[NOTE.id], 'and what says nothing stays out').toEqual({ name: 'Router', notes: 'below the stairs' })
  expect(shows(all[CARD.id]).lines).toEqual([
    line('Cardholder name', 'A Person'),
    line('Brand', 'Visa'),
    line('Number', '4242424242424242', true),
    line('Expiry month', '4'),
    line('Expiry year', '2030'),
    line('Security code', '123', true),
    line('Number', 'of the bank'),
  ])
  expect(shows(all[PERSON.id]).lines).toEqual([
    line('First name', 'A'),
    line('Last name', 'Person'),
    line('Address 1', 'Some street 1'),
    line('SSN', '000-00-0000', true),
    line('Username', 'me'),
  ])
  expect(shows(all[KEY.id]).lines).toEqual([
    line('Private key', '-----BEGIN\nmade up\n-----END', true),
    line('Public key', 'ssh-ed25519 AAAA'),
    line('Key fingerprint', 'SHA256:made/up'),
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

/** Locks as Bitwarden does, with Node's own functions: libs/legacy-crypto of its clients, and crates/bitwarden-crypto of github.com/bitwarden/sdk-internal. */
const lock = (text: string, password: string, kdf: { kdfType: 0 | 1, kdfIterations: number, kdfMemory?: number, kdfParallelism?: number }) => {
  const salt = randomBytes(16).toString('base64')
  const main = kdf.kdfType === 0
    ? pbkdf2Sync(password, salt, kdf.kdfIterations, 32, 'sha256')
    : argon2Sync('argon2id', {
      message: password,
      nonce: createHash('sha256').update(salt).digest(),
      passes: kdf.kdfIterations,
      memory: kdf.kdfMemory! * 1024,
      parallelism: kdf.kdfParallelism!,
      tagLength: 32,
    })
  const [aes, mac] = ['enc', 'mac'].map((part) => createHmac('sha256', main).update(part).update(Buffer.from([1])).digest()) as [Buffer, Buffer]
  const locked = (inside: string) => {
    const iv = randomBytes(16)
    const cipher = createCipheriv('aes-256-cbc', aes, iv)
    const data = Buffer.concat([cipher.update(inside), cipher.final()])
    return `2.${[iv, data, createHmac('sha256', mac).update(iv).update(data).digest()].map((part) => part.toString('base64')).join('|')}`
  }
  return { encrypted: true, passwordProtected: true, salt, ...kdf, encKeyValidation_DO_NOT_EDIT: locked('b2c3d4e5-0000-4000-8000-000000000000'), data: locked(text) }
}

test('a locked file of Bitwarden opens with its password only', async () => {
  for (const kdf of [{ kdfType: 0, kdfIterations: 600_000 }, { kdfType: 1, kdfIterations: 2, kdfMemory: 16, kdfParallelism: 4 }] as const) {
    const file = lock(PLAIN, 'pass wörd', kdf)
    expect(await found(JSON.stringify(file, null, 2), 'pass wörd')).toEqual(await found(PLAIN))
    await expect(found(JSON.stringify(file))).rejects.toThrow(refused('password'))
    await expect(found(JSON.stringify(file), 'another')).rejects.toThrow(refused('password'))
    const changed = { ...file, data: file.data.replace(/^2\.../, '2.AA') }
    await expect(found(JSON.stringify(changed), 'pass wörd'), 'the password is right, and the file is not whole').rejects.toThrow(refused('damaged'))
  }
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
      'login,Shop,https://a.example/,"[{""url"":""https://a.example/"",""mode"":0},{""url"":""https://b.example/"",""mode"":1}]",me,,pw,,,1795031204,1795031204,Home',
    ],
    [{ ...LOGIN_ROW, sites: ['https://a.example/', 'https://b.example/'], folder: 'Home' }],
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
        sites: ['https://a.example/', 'https://b.example', 'https://c.example:8443/'],
        code: OTP,
        folder: 'Home',
        favourite: true,
        lines: [line('fields', 'Customer: 1234\nPIN: 0042', true)],
      },
      NOTE_ROW,
    ],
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
    { name: 'Shop', password: 'pw', lines: [line('security question', 'First pet?', true), line('', 'beyond', true), line('Website', 'https://sh op.example')] },
  ])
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

test('the lines of a login stay in their order, and one that a person adds comes last', async () => {
  const names = Array.from({ length: 12 }, (_, at) => `Line ${at}`)
  const long = item(1, { fields: names.map((name) => ({ name, value: 'x', type: 0, linkedId: null })) })
  const one = await device(await found(JSON.stringify({ items: [long] })))
  await one.set(long.id, { [`line ${newLineId()}`]: line('Mine', 'x') })
  expect(toLogin((await one.list())[0]!.fields).lines.map(({ name }) => name)).toEqual([...names, 'Mine'])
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
  const lines = [line('Website', 'no address'), line('Website', 'https://a.field'), line('PIN', '1', true)].map((line, at) => ({ id: `${at}`, ...line }))
  const own = await one.set(null, toFields({ name: 'Own', username: 'me', sites: ['https://own.example'], lines }))
  const gone = await one.set(null, { name: 'Gone', password: 'old' })
  await one.remove(gone)
  await one.set(CARD.id, { 'line 004': line('Valid until', '2034') })
  await one.set(PERSON.id, { password: 'a login now' })
  await one.set(KEY.id, { 'line 000': null })
  const items = Object.fromEntries((await out(one)).items.map((item) => [item.id, item]))
  expect(items[gone]).toBeUndefined()
  expect(items[own]).toMatchObject({
    type: 1,
    fields: [{ name: 'Website', value: 'https://a.field', type: 0 }, { name: 'PIN', value: '1', type: 1 }],
    login: { username: 'me', password: null, uris: [{ uri: 'https://own.example', match: null }, { uri: 'no address', match: null }] },
  })
  expect(items[CARD.id]).toMatchObject({ type: 3, card: { ...PARTS, expYear: '2034' }, fields: [{ name: 'Number', value: 'of the bank', type: 0 }] })
  expect(items[PERSON.id]).toMatchObject({ type: 1, login: { password: 'a login now' } })
  expect(items[PERSON.id]!.fields).toHaveLength(5)
  // Bitwarden refuses a whole file for one key without its private half
  expect(items[KEY.id]).toMatchObject({ type: 2, fields: [{ name: 'Public key', value: 'ssh-ed25519 AAAA', type: 0 }, { name: 'Key fingerprint', type: 0 }] })
})
