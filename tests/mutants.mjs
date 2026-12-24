// Takes each protection out of a copy of the vault's code, one at a time, and expects a test to notice.
import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const mutants = [
  ['the header is not bound to the body', 'file', 'unlock(key, body, line)', 'unlock(key, body, nothing)', 'join(text, spaces), line)', 'join(text, spaces), nothing)'],
  ['the size is not hidden', 'file', 'BLOCK - (text.length % BLOCK)', '1'],
  ['one nonce for everything', 'file', 'const iv = random(NONCE)', 'const iv = new Uint8Array(NONCE)'],
  ['one salt for everything', 'file', 'const salt = random(16)', 'const salt = new Uint8Array(16)'],
  ['a password is taken as it was typed', 'file', ".normalize('NFKC')", ''],
  ['full-width letters are other letters', 'file', "'NFKC'", "'NFC'"],
  ['a password is trimmed', 'file', 'password.normalize', 'password.trim().normalize'],
  ['a new main password is not tried', 'file', 'await keyIn(header, password)', ''],
  ['too little memory is a wrong password', 'file', "const made = stretch(password, Uint8Array.fromHex(salt))", "const made = await (async () => stretch(password, Uint8Array.fromHex(salt)))().catch(refuse('password'))"],
  ['a header without its parts is a wrong password', 'file', '|| !whole', ''],
  ['the form of another program stays', 'file', 'merge(JSON.parse(decode(text)).items, {})', 'JSON.parse(decode(text)).items'],
  ['a newer format is damage', 'file', "throw new Refused('newer')", "throw new Refused('damaged')"],
  ['a key opens every vault', 'file', '(await nameOf(key)) !== header.vault', 'false'],
  ['a file is not opened again', 'file', '!same(await open(file, vault.key), vault)', 'false'],
  ['an older main password comes back', 'file', 'header: later ?', 'header: false ?'],
  ['our main password always stays', 'file', '&& compare(ours.header.password.stamp, theirs.header.password.stamp) > 0', ''],
  ['another vault brings its main password', 'file', 'ours.header.vault === theirs.header.vault &&', ''],
  ['no earlier values', 'items', 'const KEEP = 10', 'const KEEP = 1'],
  ['earlier values without an end', 'items', '.slice(0, KEEP)', ''],
  ['what is written twice stays twice', 'items', '!at || compare(write, writes[at - 1]!)', 'true || !at || write || writes'],
  ['only the clock counts', 'items', '?? 0) + 1), by', '?? 0) * 0), by'],
  ['the clock does not count', 'items', 'Math.max(clock, ', 'Math.max(0, '],
  ['a field that is not mentioned is taken away', 'items', 'value !== undefined && ', ''],
  ['an erased value comes back', 'items', ' || one.length - other.length', ' || other.length - one.length'],
  ['an erased value covers what nobody saw', 'items', 'writes.filter(({ length }) => length > 2)', 'writes[0]?.length === 2 ? [] : writes.filter(({ length }) => length > 2)'],
  ['every writer has one name', 'device', 'const by = () => random(4).toHex()', "const by = () => 'one'"],
  ['a writer keeps its name', 'device', 'const by = () => random(4).toHex()', 'const name = random(4).toHex()\n  const by = () => name'],
  ['an older main password opens a device that has a new one', 'device', '!equal(both?.header, vault.header)', '!both'],
  ['a refusal has the day of the main password before', 'device', 'both?.header.password.stamp[0]', 'vault.header.password.stamp[0]'],
  ['a person joins what they did not see', 'device', 'found.version !== version', 'false'],
  ['what a later version adds is shown as a login', 'device', 'isThere(item) && !item.kind', 'isThere(item)'],
  ['the key of another vault counts', 'device', '(await nameOf(own)) === read(file).header.vault ? own', 'true ? own'],
  ['changes do not take turns', 'device', 'await alone(async () => {\n      const kept = await store.read()\n      const before', 'await (async (work: () => Promise<void>) => work())(async () => {\n      const kept = await store.read()\n      const before'],
  ['a change of nothing is written', 'device', 'if (!same(before, after)) await', 'await'],
  ['a new vault replaces the one that is there', 'device', "if ((await store.read()).file) throw new Refused('other')", ''],
  ['a copy from FKN replaces ours', 'device', 'file ? mergeCopies(await open(file, own ?? theirs.key), theirs) : theirs', 'theirs'],
  ['who learns nothing writes', 'device', 'same(both, theirs) ? bytes : await', 'await'],
  ['a sync opens a locked window', 'device', 'passkey: stays })', 'passkey: stays })\n      key = theirs.key'],
  ['a vault that was taken off comes back', 'device', 'if (own && !(await keyOf(file, own))) return undefined', ''],
  ['a window goes by a key that is no longer good', 'device', 'await keyOf(before.file)', 'key'],
  ['an empty account is not asked about', 'device', 'version === null && over !== null', 'false'],
  ['the word for one version counts for another', 'device', 'version !== null && version !== over', 'version !== null && over === undefined', 'if (version !== over && version', 'if (over === undefined && version'],
  ['a copy that came meanwhile is written over what was looked at', 'device', 'if (version !== over && version !== seen?.version) continue', ''],
  ['a file that does not open is written over', 'device', 'return { state: error.why, version }', '{}'],
  ['a copy here that does not open is blamed on the one at FKN', 'device', 'theirs = await open(there.file, own)', 'theirs = await open(there.file, own)\n          await open(before.file!, own)'],
  ['a late answer counts for whatever copy is there', 'device', '!kept.file || end(kept.file) !== end(file)', '!kept.file'],
  ['an edit during the upload counts as sent', 'device', 'seen: { version: landed, end: end(file) }', 'seen: { version: landed, end: end(kept.file) }', '!kept.file || end(kept.file) !== end(file)', '!kept.file'],
  ['a file that nobody can read is an empty account', 'device', "found ? 'damaged' : 'empty'", "'empty'"],
  ['what comes from FKN takes the passkey away', 'device', ', passkey: stays }', ' }'],
  ['what goes to FKN takes the passkey away', 'device', '{ ...kept, seen: { version: landed', '{ file, seen: { version: landed'],
  ['a passkey stays for another vault', 'device', '(await keyOf(file, theirs.key)) && passkey', 'passkey'],
  ['a passkey gets the key of the vault before', 'device', 'const own = await keyOf(kept.file)', 'const own = key'],
  ['a passkey is asked the same question again', 'device', '{ ...passkey, question: next.question, locked: await lockKey(own, next.answer) }', 'passkey'],
  ['a passkey takes back what is saved meanwhile', 'device', 'answer: Bytes }) =>\n      alone(async () => {\n        const { passkey, ...kept }', 'answer: Bytes }) =>\n      (async (work: () => Promise<void>) => work())(async () => {\n        const { passkey, ...kept }'],
  ['a new passkey takes back what is saved meanwhile', 'device', 'answer: Bytes }) =>\n      alone(async () => {\n        const kept', 'answer: Bytes }) =>\n      (async (work: () => Promise<void>) => work())(async () => {\n        const kept'],
  ['switching the passkey off takes back what is saved meanwhile', 'device', 'dropPasskey: () =>\n      alone(', 'dropPasskey: () =>\n      (async (work: () => Promise<void>) => work())('],
  ['a passkey forgets what was sent', 'device', '{ ...kept, passkey: { ...passkey, question', '{ file: kept.file, passkey: { ...passkey, question'],
  ['a new passkey forgets what was sent', 'device', '{ ...kept, passkey: { ...passkey, locked', '{ file: kept.file, passkey: { ...passkey, locked'],
  ['a page gets what only the answer opens', 'device', '{ id: passkey.id, transports: passkey.transports, question: passkey.question }', 'passkey'],
  ['a login that is saved stays deleted', 'device', '{ ...fields, deleted: null }', 'fields'],
  ['a backup overwrites', 'device', '!left(both[id]![name]).length', 'name'],
  ['a backup counts as typed now', 'device', 'Object.fromEntries(back), by(), seconds())', 'Object.fromEntries(back), by())'],
  ['an import turns values back', 'device', '!left(items[id]?.[name]).some(([, , before]) => equal(before, value)) && ', ''],
  ['a file gives a login one more website', 'device', " && !(name.startsWith('site ') && isThere(items[id]))", ''],
  ['an erased login comes back without its website', 'device', "name.startsWith('site ') && isThere(items[id])", "name.startsWith('site ') && items[id]"],
  ['an import counts as typed now', 'device', 'Object.fromEntries(fresh), by(), seconds())', 'Object.fromEntries(fresh), by())'],
  ['a file has no date', 'device', 'Math.floor(Date.now() / 1000)', '0'],
  ['an edit takes back what came in meanwhile', 'login', '!equal(was[name], is[name])', 'was || equal'],
  ['a change goes out before the first sync', 'vault', 'if ((await store.read()).seen) await', 'await'],
  ['the yes to one empty account counts for another', 'vault', '(await fkn.name()) === asked', '(await fkn.name()) !== undefined || asked'],
  ['two syncs at once', 'vault', 'if (running) return', 'if (running && !running) return'],
  ['whoever asks in the middle gets the sync that did not see their change', 'vault', 'changed ? running', 'false ? running'],
  ['a secret of a counter gives a code', 'code', '/^otpauth:\\/\\/totp\\//i', '/^otpauth:/i'],
  ['two logins with one site and username become one', 'import', 'all.every((other) => equal(other.fields, fields))', 'true'],
  ['a login has another name at every import', 'import', "several(fields, 'site')[0]?.[0] ?? fields.name, fields.username", 'Math.random()'],
  ['a later version gives every login another name', 'import', '.slice(0, 16)', '.slice(0, 18)'],
  ['letters that are no letters are guessed', 'import', '{ fatal: true }', '{}'],
  ['our own file is one of another program', 'import', "if (isBackup(file)) return 'backup'", ''],
  ['a wrong password is a broken file', 'bitwarden', 'throw new Refused(why)', "throw new Refused('damaged')"],
  ['a changed file opens', 'bitwarden', "if (!(await crypto.subtle.verify('HMAC', seal, tag, join(iv, text)))) throw new Refused(why)", ''],
  ['the page stands still while a file opens', 'bitwarden', '{ argon2idAsync }', '{ argon2id }', 'await argon2idAsync(', 'argon2id('],
  ['a file for one account is read as it is', 'bitwarden', "if (encrypted) return 'account'", ''],
  ['a file of another program is one of Bitwarden', 'bitwarden', "if (!items.every(({ type }) => typeof type === 'number')) throw new Refused('damaged')", ''],
  ['a key goes back without its private half', 'bitwarden', "(kind !== 'sshKey' || parts.privateKey)", 'true'],
  ['a login is offered where it must never be filled', 'bitwarden', '({ match }) => match !== NEVER', '() => true'],
  ['a line of a person goes out as an address', 'bitwarden', 'id.startsWith(ADDRESS) && ', ''],
  ['an address loses the rule never on its way back', 'bitwarden', ' || ruleOf(value) === NEVER', ''],
  ['a checkbox hides what was typed in its place', 'bitwarden', '/^(true|false)$/.test(value) && ', ''],
  ['deleted logins go out', 'bitwarden', '=> !deleted)', '=> !deleted || true)'],
  ['a login of a list is offered where it must never be filled', 'csv', '({ mode }) => mode !== NEVER', '() => true'],
  ['a note of LastPass falls apart into logins', 'csv', "names.includes('grouping') ? names.length : 0", '0'],
  ['short rows of any list become one', 'csv', "names.includes('grouping') ? names.length : 0", 'names.length'],
  ['a row that was cut off takes the next one with it', 'csv', ' && last.length + row.length <= width + 1', ''],
  ['a comma in a link brings a site that nobody saved', 'csv', "?.value.split(', ')", "?.value.split(',')"],
  ['a comma in a link brings one through the list of Bitwarden', 'csv', '...sure]', '...sure, ...unsure]'],
  ['a name in a link brings one', 'csv', "cell.includes('@') ? [cell] : ", ''],
  ['only the first address of a login counts', 'csv', '/[^:/][/?#]/.test(address)', 'address'],
  ['a column that nobody knows is lost', 'csv', 'lines: others.map(', 'lines: [].map('],
  ['a column that nobody knows is shown', 'csv', 'hidden: !KNOWN.includes(name)', 'hidden: false'],
  ['any list is a list of passwords', 'csv', "throw new Refused('damaged')", '{}'],
  ['an address that is none is one', 'tidy', 'URL.canParse(address) ?', 'address ?'],
  ['each browser finds addresses of its own', 'tidy', '([\\w.:[\\]\\-\\u0080-\\uffff]+)(?:[/?#]|$)', '([^/?#]+)'],
  ['an address inside another one makes both none', 'tidy', '/^[^/]*:\\/\\//.test(text)', "text.includes('://')"],
  ['a line is known by its place', 'tidy', 'lines.slice(0, at).filter((line) => line.name === name).length', 'at'],
  ['two lines with one name become one', 'tidy', '(line) => line.name === name)', '() => false)'],
  ['some letters are likelier', 'maker', 'number < 2 ** 32 - (2 ** 32 % from.length)', 'number >= 0'],
  ['a password lacks a kind of letter', 'maker', 'kinds.every(', 'kinds.some('],
  ['a short password never ends', 'maker', 'length: length > kinds.length ? length : kinds.length', 'length'],
  ['a common password in capitals will do', 'maker', '.toLowerCase()', ''],
  ['a short main password will do', 'maker', '.length < 12', '.length < 11'],
  ['what was saved for https is filled on http', 'site', "saved?.protocol === 'http:' && page.protocol === 'https:' &&", ''],
  ['another port is the same place', 'site', 'saved.host === page.host', 'saved.hostname === page.hostname'],
  ['another host on http is near', 'site', "page.protocol === 'https:' && sites", 'sites'],
  ['a login goes to a website it was not saved for', '../extension/beside', "groupOf(sites, page) === 'other'", 'false'],
  ['a frame of another website is filled', '../extension/beside', 'origin === site || isNear(origin, site)', 'origin'],
  ['a page that asks for the old password gets the new one', '../extension/beside', 'password, before, code', 'password, code'],
  ['a page that never answers holds up the popup', '../extension/beside', 'Promise.race([look(tabId), late])', 'look(tabId)'],
  ['an answer that got lost leaves the popup empty', '../extension/beside', 'offer(tabId, kinds).catch(() => undefined)', 'offer(tabId, kinds)'],
  ['a popup in a window of its own is for another tab', '../extension/beside', 'Number(location.search.slice(1))', '0'],
  ['a refusal loses its reason on the way', '../extension/bridge', 'if (error instanceof Refused) return { refused: error.why, since: error.since }', ''],
  ['whoever asks while the background starts finds the vault locked', '../extension/background', 'return ready.then(', 'return Promise.resolve().then('],
  ['a computer that slept finds the vault open', '../extension/background', '.then(lockIfLate).then(() => answer', '.then(() => answer'],
  ['the vault stays open when the computer locks', '../extension/background', "state !== 'locked' ||", 'state ||'],
  ['the vault locks with the computer though nobody asked for it', '../extension/background', '|| !(await settings.read()).lockAfter', ''],
  ['the vault stays open without a window', '../extension/background', 'if ((await chrome.windows.getAll()).length) return', 'return'],
  ['the script for web pages gets into our own website', '../extension/background', "if (url!.startsWith('https://vault.fkn.app/')) continue", ''],
  ['FKN is asked though nothing waits', '../extension/background', 'if (shared && unsent)', 'if (shared)'],
  ['what waits is never sent', '../extension/background', 'if (shared && unsent)', 'if (false)'],
  ['an unfinished edit can be read while the vault is locked', '../extension/background', 'await turnDraft(before, now).catch(() => {})', ''],
  ['an unfinished edit that does not open holds up the vault', '../extension/background', 'turnDraft(before, now).catch(() => {})', 'turnDraft(before, now)'],
  ['the next vault on this device shows what was typed before', '../extension/background', 'await chrome.storage.session.clear()', ''],
  ['the next vault on this device shows the sites of the one before', '../extension/background', 'await settings.write({ never: [] })', ''],
  ['the passkey pulls somebody away from where they went', '../extension/background', 'if (!own.active) return', 'if (false) return'],
  ['the popup opens though the passkey did not', '../extension/background', 'if (opened) await openPopup(page)', 'await openPopup(page)'],
  ['a question that ends by itself brings the browser to the front', '../extension/background', 'if (opened || focused) await', 'await'],
  ['the popup cannot open after a window of the system', '../extension/background', 'if (opened || focused) await', 'if (focused) await'],
  ['the tab of the passkey closes though the page is gone', '../extension/background', '{ active: true }).catch(() => undefined)', '{ active: true }).catch(() => own)'],
  ['what is typed waits though there is no vault', '../extension/offer', '|| !(await vault.status()).vault', ''],
  ['a sign-in without an address is offered', '../extension/background', "&& origin?.startsWith('http')", ''],
  ['what is typed waits for good', '../extension/background', "else if (name !== 'sync') await chrome.storage.session.remove(name)", "else if (name !== 'sync') void name"],
  ['what is typed stays after its tab', '../extension/offer', 'if (!tab) return drop(tabId)', 'if (!tab) return'],
  ['what the vault has is offered again', '../extension/offer', 'fields.password === now)) return', 'now === undefined)) return'],
  ['a new password makes a second login', '../extension/offer', 'meant.filter(() => newPassword && !username && meant.length === 1),', ''],
  ['another service of the same company gets the password', '../extension/offer', "groupOf(toLogin(fields).sites, page) === 'here'", 'groupOf'],
  ['an update lets a login be filled on http', '../extension/offer', 'fields: { password: now } }', 'fields: { password: now, [`site ${site}`]: true } }'],
  ['a username goes to another website', '../extension/offer', 'before && !isRefused && isNear(before.site, site) ? before', 'before && !isRefused ? before'],
  ['a username that comes alone takes the place of a password', '../extension/offer', '{ ...waits, alone: typed.username }', '{ ...waits, ...typed, password: undefined }'],
  ['who opens the popup to fill gets the offer', '../extension/offer', 'typed.newPassword || !kinds.length ? found : undefined', 'found'],
  ['a password that was refused waits on after the username is typed again', '../extension/offer', '!isRefused && ', ''],
  ['a new account is forgotten when the next page asks for its username', '../extension/offer', '&& !before?.newPassword && isSame', '&& isSame'],
  ['a password that the website did not take is offered', '../extension/offer', 'if (asksAgain && !newPassword) await drop(tabId)', ''],
  ['the offer takes the keyboard from somebody who types', '../extension/offer', ' && !(await isTyping(tabId))', ''],
  ['what waits is lost on the way to another website', '../extension/offer', '&& isNear(origin, site) && kinds', '&& kinds'],
  ['a choice that is taken back stays', '../extension/settings', 'value === undefined ? [name] : []', '[]'],
]

const here = fileURLToPath(new URL('..', import.meta.url))
const copies = realpathSync(mkdtempSync(join(tmpdir(), 'vault-mutants-')))
const pathOf = (file) => join('src/vault', `${file}.ts`)

/** What the tests that reach these files say when one of them fails. */
const complaint = async (copy, files) => {
  // not the lives, which are random and cannot notice every one
  const args = ['vp', 'test', 'related', ...files, '--run', '--exclude', 'tests/lives/**', '--bail', '1', '--maxWorkers', '1']
  const { code, stdout } = await promisify(execFile)('npx', args, { cwd: copy, maxBuffer: Infinity }).catch((error) => error)
  if (code && !/Tests .*failed/.test(stdout)) throw new Error(`the tests did not run:\n${stdout}`)
  return code && stdout
}

const left = mutants.values()
/** Takes one after the other of those that are left, beside the others that do the same. */
const work = async (name) => {
  const copy = join(copies, name)
  cpSync(here, copy, { recursive: true, filter: (path) => !['node_modules', 'build', 'test-results', '.git'].includes(basename(path)) })
  symlinkSync(join(here, 'node_modules'), join(copy, 'node_modules'))
  const why = await complaint(copy, new Set(mutants.map(([, file]) => pathOf(file))))
  if (why) throw new Error(`the tests fail as they are:\n${why}`)
  for (const [name, file, ...changes] of left) {
    const path = join(copy, pathOf(file))
    const source = readFileSync(path, 'utf8')
    let changed = source
    for (let at = 0; at < changes.length; at += 2) {
      if (!changed.includes(changes[at])) throw new Error(`"${name}" no longer finds its line in ${file}.ts`)
      changed = changed.replace(changes[at], () => changes[at + 1])
    }
    writeFileSync(path, changed)
    const isNoticed = await complaint(copy, [pathOf(file)])
    writeFileSync(path, source)
    console.log(isNoticed ? 'noticed ' : 'MISSED  ', name)
    if (!isNoticed) process.exitCode = 1
  }
}

try {
  await Promise.all(['one', 'two', 'three', 'four'].map(work))
} finally {
  rmSync(copies, { recursive: true, maxRetries: 5 })
}
