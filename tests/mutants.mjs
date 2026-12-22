// Takes each protection out of a copy of the vault's code, one at a time, and expects a test to notice.
//   node tests/mutants.mjs tests/lives     the same with the random lives, which cannot notice every one
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const mutants = [
  ['the header is not bound to the body', 'file', 'unlock(key, body, line)', 'unlock(key, body, nothing)', 'join(text, spaces), line)', 'join(text, spaces), nothing)'],
  ['the size is not hidden', 'file', 'BLOCK - (text.length % BLOCK)', '1'],
  ['one nonce for everything', 'file', 'const iv = random(NONCE)', 'const iv = new Uint8Array(NONCE)'],
  ['a password is taken as it was typed', 'file', ".normalize('NFKC')", ''],
  ['full-width letters are other letters', 'file', "'NFKC'", "'NFC'"],
  ['a password is trimmed', 'file', 'password.normalize', 'password.trim().normalize'],
  ['a new main password is not tried', 'file', 'await keyIn(header, password)', ''],
  ['too little memory is a wrong password', 'file', "const made = stretch(password, fromHex(salt))", "const made = await (async () => stretch(password, fromHex(salt)))().catch(refuse('password'))"],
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
  ['what is written twice stays twice', 'items', '!at || compare(stamp, writes[at - 1]![1])', 'true || !at || writes || stamp'],
  ['only the clock counts', 'items', 'Math.max(highest, at + 1)', 'Math.max(highest, at * 0)'],
  ['a deletion hides newer values', 'items', 'covers(gone?.[name], newest![1])', '!!gone?.[name] && !!newest'],
  ['erased values stay', 'items', '!covers(erased[name], stamp)', '!!erased && !!stamp'],
  ['every writer has one name', 'device', 'const by = () => toHex(random(4))', "const by = () => 'one'"],
  ['a writer keeps its name', 'device', 'const by = () => toHex(random(4))', 'const name = toHex(random(4))\n  const by = () => name'],
  ['an older main password opens a device that has a new one', 'device', '!equal(header, vault.header)', 'false'],
  ['a person joins what they did not see', 'device', 'found.version !== version', 'false'],
  ['what a later version adds is shown as a login', 'device', ' && !fields.kind', ''],
  ['the key of another vault counts', 'device', '(await nameOf(key)) === read(file).header.vault ? key', 'true ? key'],
  ['changes do not take turns', 'device', 'await alone(async () => {\n      const kept = await store.read()\n      const before', 'await (async (work: () => Promise<void>) => work())(async () => {\n      const kept = await store.read()\n      const before'],
  ['a change of nothing is written', 'device', 'if (!same(before, after)) await', 'await'],
  ['a new vault replaces the one that is there', 'device', "if ((await store.read()).file) throw new Refused('other')", ''],
  ['a copy from FKN replaces ours', 'device', 'file ? mergeCopies(await open(file, own), theirs) : theirs', 'theirs'],
  ['who learns nothing writes', 'device', 'same(both, theirs) ? bytes : await', 'await'],
  ['a sync opens a locked window', 'device', 'seen: { version, end: end(bytes) } })', 'seen: { version, end: end(bytes) } })\n      key = theirs.key'],
  ['an empty account is not asked about', 'device', 'version === null && replace !== null', 'false'],
  ['the word for one version counts for another', 'device', 'version !== replace &&', 'replace === undefined &&'],
  ['a file that does not open is written over', 'device', 'return { state: error.why, version }', '{}'],
  ['an upload counts for whatever vault is there', 'device', 'kept.file && read(kept.file).header.vault === read(file).header.vault', 'kept.file'],
  ['an edit during the upload counts as sent', 'device', 'seen: { version: landed, end: end(file) }', 'seen: { version: landed, end: end(kept.file) }'],
  ['a file that nobody can read is a wrong password', 'device', "found ? 'damaged' : 'password'", "'password'"],
  ['a backup overwrites', 'device', '!isGone(item) && isGone(both[id]!)', '!isGone(item)'],
  ['an import turns values back', 'device', '!had(id, name, value)', 'had !== undefined || value'],
  ['an edit takes back what came in meanwhile', 'login', '!equal(was[name], is[name])', 'was || equal'],
  ['a change goes out before the first sync', 'vault', 'if ((await store.read()).seen) await', 'await'],
  ['two syncs at once', 'vault', 'if (running) return', 'if (running && !running) return'],
  ['whoever asks in the middle gets the sync that did not see their change', 'vault', 'changed ? running', 'false ? running'],
]

const [suite = 'tests/unit'] = process.argv.slice(2)
const here = fileURLToPath(new URL('..', import.meta.url))
const copy = mkdtempSync(join(tmpdir(), 'vault-mutants-'))
const passes = () => {
  const { status, stdout } = spawnSync('npx', ['vp', 'test', 'run', suite], { cwd: copy, encoding: 'utf8', maxBuffer: Infinity })
  if (status !== 0 && !/Tests .*failed/.test(stdout)) throw new Error(`the tests did not run:\n${stdout}`)
  return status === 0
}

try {
  for (const name of ['src', 'tests', 'docs', 'package.json', 'tsconfig.json', 'vite.config.ts']) cpSync(join(here, name), join(copy, name), { recursive: true })
  symlinkSync(join(here, 'node_modules'), join(copy, 'node_modules'))
  if (!passes()) throw new Error('the tests fail as they are')
  for (const [name, file, ...changes] of mutants) {
    const path = join(copy, `src/vault/${file}.ts`)
    const source = readFileSync(path, 'utf8')
    let changed = source
    for (let at = 0; at < changes.length; at += 2) {
      if (!changed.includes(changes[at])) throw new Error(`"${name}" no longer finds its line in ${file}.ts`)
      changed = changed.replace(changes[at], () => changes[at + 1])
    }
    writeFileSync(path, changed)
    const missed = passes()
    writeFileSync(path, source)
    console.log(missed ? 'MISSED  ' : 'noticed ', name)
    if (missed) process.exitCode = 1
  }
} finally {
  rmSync(copy, { recursive: true })
}
