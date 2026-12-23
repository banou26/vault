// Releases one version. docs/release.md says how, and where the keys come from.
//
//   node scripts/release.mjs 0.1.0 --try     builds and checks it, and says what would go where
//   ... | node scripts/release.mjs 0.1.0     publishes it, with the keys as JSON from the standard input
//
// After a stop in the middle the same command goes on with the same commit, and does nothing twice.

import { execFile } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { text } from 'node:stream/consumers'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { chrome, firefox, read, until, website } from './places.mjs'

const here = fileURLToPath(new URL('..', import.meta.url))
const say = console.log

/** Not `spawnSync`: while that waits, nobody here sees that a server closed its line, and the next question goes out on it. */
const run = async (folder, program, ...args) => {
  const running = promisify(execFile)(program, args, { cwd: folder })
  running.child.stdin.end()
  const { stdout } = await running.catch(({ message, stdout }) => {
    throw new Error(`${message}\n${stdout}`)
  })
  return stdout.trim()
}

/** Goes on once GitHub has checked a commit, and only when it is green. */
const checked = async (commit) => {
  const what = `GitHub's check of ${commit}`
  say(`Waiting for ${what}`)
  const look = async () => {
    const answer = await read(`https://api.github.com/repos/banou26/vault/commits/${commit}/check-runs?check_name=check`)
    const [check] = answer.check_runs
    if (check?.conclusion && check.conclusion !== 'success') throw new Error(`${what} is not green: ${check.conclusion}, ${check.html_url}`)
    return check?.conclusion
  }
  // without a key GitHub answers 60 times an hour
  await until(what, look, 120, 30)
}

/** A fresh clone, on the commit of the version: a new one on top of `main`, or the one at origin when the version was begun before. */
const commitOf = async (version, clone) => {
  if (await run(here, 'git', 'status', '--porcelain')) throw new Error('Something here is not committed')
  await run(here, 'git', 'clone', '--quiet', '--branch', 'main', await run(here, 'git', 'remote', 'get-url', 'origin'), clone)
  const newest = await run(clone, 'git', 'rev-parse', 'HEAD')
  if ((await run(here, 'git', 'rev-parse', 'HEAD')) !== newest) throw new Error('This is not the newest commit of main. Pull or push first')

  const tag = `v${version}`
  const [last] = (await run(clone, 'git', 'tag', '--merged', 'main', '--sort=-version:refname', '--list', 'v*')).split('\n')
  if (last.localeCompare(tag, 'en', { numeric: true }) > 0) throw new Error(`${last} is newer, and was begun already`)
  if (last === tag) {
    say(`Going on with ${version} as it was begun. Later commits of main are not in it`)
    await run(clone, 'git', 'checkout', '--quiet', tag)
  } else {
    await checked(newest)
    await run(clone, 'npm', 'version', version, '--message', 'chore: 🔖release %s')
  }
  return run(clone, 'git', 'rev-parse', 'HEAD')
}

/** Builds from the archive that Mozilla gets, so that it is sure to give the same packages, and puts all of them into build/release. */
const packagesOf = async (version, clone, tree) => {
  const out = join(here, 'build/release')
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const zip = (what) => join(out, `vault-${version}-${what}.zip`)
  await run(clone, 'git', 'archive', '--output', zip('source'), 'HEAD')
  await run(here, 'unzip', '-q', zip('source'), '-d', tree)
  await run(tree, 'npm', 'ci')
  await run(tree, 'npm', 'run', 'build')
  // the word stands where only the owner can fill something in
  await run(tree, 'node', 'scripts/packages.mjs', '[OWNER:')

  cpSync(join(tree, 'build/site'), join(out, 'site'), { recursive: true })
  for (const browser of ['chrome', 'firefox']) await run(join(tree, 'build', browser), 'zip', '-qrXD', zip(browser), '.')
  return {
    site: join(out, 'site'),
    chrome: zip('chrome'),
    firefox: zip('firefox'),
    source: zip('source'),
    manifest: JSON.parse(readFileSync(join(tree, 'build/firefox/manifest.json'), 'utf8')),
    description: readFileSync(join(tree, 'store/description.txt'), 'utf8'),
    notes: readFileSync(join(tree, 'store/notes.txt'), 'utf8'),
  }
}

/** They stay in this program: files, arguments and the environment can be read by others. An error about JSON would quote them. */
const readKeys = async () => {
  try {
    return JSON.parse(process.stdin.isTTY ? '' : await text(process.stdin))
  } catch {
    throw new Error('The keys have to come as JSON from the standard input: docs/release.md')
  }
}

/** Hands everything over before anything is published, so that a refusal comes while nothing has happened yet. */
const publish = async (places) => {
  const missing = []
  for (const place of places) if (place.look && !(await place.look())) missing.push(place)
  for (const { prepare } of missing) await prepare()
  for (const { send } of missing) await send()
}

const release = async (version, isTry, work) => {
  const clone = join(work, 'clone')
  const commit = await commitOf(version, clone)
  say(`Building ${version} from ${commit}`)
  const it = { version, commit, ...(await packagesOf(version, clone, join(work, 'tree'))) }
  // not before: a build runs programs of many others, and they could read the keys from the memory of this one
  const keys = isTry ? {} : await readKeys()
  const places = [
    { name: 'Website', files: [it.site], at: 'https://dash.cloudflare.com', ...(keys.cloudflare && website(it, keys.cloudflare)) },
    { name: 'Chrome', files: [it.chrome], at: 'https://chrome.google.com/webstore/devconsole', ...(keys.chrome && chrome(it, keys.chrome)) },
    // always by hand: its API does not say which version it has, so nobody could tell what a second start did
    { name: 'Edge', files: [it.chrome], at: 'https://partner.microsoft.com/dashboard/microsoftedge' },
    // the last one: Mozilla may publish within minutes, and nothing calls a version back there
    { name: 'Firefox', files: [it.firefox, it.source], at: 'https://addons.mozilla.org/developers', ...(keys.firefox && firefox(it, keys.firefox)) },
  ]
  const goes = ({ files, at }) => `${files.map((file) => relative(here, file)).join(' and ')} to ${at}`
  if (isTry) return places.forEach((place) => say(`${place.name}: ${goes(place)}`))

  await run(clone, 'git', 'push', '--quiet', '--atomic', 'origin', 'main', `v${version}`)
  await run(here, 'git', 'pull', '--quiet', '--ff-only', 'origin', 'main')
  await checked(commit)
  try {
    await publish(places)
  } finally {
    for (const place of places) {
      const now = place.look ? await place.look().catch((error) => error.message) : `by hand, ${goes(place)}`
      say(`${place.name}: ${now ?? `${version} is not there`}`)
    }
  }
}

const work = mkdtempSync(join(tmpdir(), 'vault-'))
try {
  const [version, option] = process.argv.slice(2)
  const isTry = option === '--try'
  if (!/^\d+\.\d+\.\d+$/.test(version) || (option && !isTry)) throw new Error('node scripts/release.mjs 0.1.0 [--try]')
  await release(version, isTry, work)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
