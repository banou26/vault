// Releases one version. docs/release.md says how, and where the keys come from.
//
//   node scripts/release.mjs 0.1.0 --try     builds and checks it, and says what would go where
//   ... | node scripts/release.mjs 0.1.0     publishes it, with the keys as JSON from the standard input
//
// After a stop in the middle the same command goes on with the same commit, and does nothing twice.

import { execFile } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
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

/** They stay in this program: files, arguments and the environment can be read by others. An error about JSON would quote them. */
const keysFrom = async (input) => {
  try {
    return JSON.parse(input.isTTY ? '' : await text(input))
  } catch {
    throw new Error('The keys have to come as JSON from the standard input: docs/release.md')
  }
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

  const isBegun = (await run(clone, 'git', 'tag', '--list', `v${version}`)) !== ''
  if (isBegun) await run(clone, 'git', 'checkout', '--quiet', `v${version}`)
  else {
    await checked(newest)
    await run(clone, 'npm', 'version', version, '--message', 'chore: 🔖release %s')
  }
  return { isBegun, commit: await run(clone, 'git', 'rev-parse', 'HEAD') }
}

/** What may be in the builds. Anything else ends the release until it is named here. */
const everywhere = [/^icon-\d+\.png$/, /^licenses\/\w+\.txt$/]
const extension = [...everywhere, /^manifest\.json$/, /^[\w-]+\.(css|html|js)$/]
const belongs = {
  site: [
    ...everywhere,
    /^(_headers|icon\.svg|manifest\.webmanifest|worker\.js)$/,
    /^((\.well-known|carry|privacy)\/)?(404|index)\.html$/,
    /^privacy\/privacy\.css$/,
    /^assets\/[\w-]+\.(css|js)$/,
  ],
  chrome: extension,
  firefox: extension,
}

const filesIn = (folder) => readdirSync(folder, { recursive: true }).filter((name) => statSync(join(folder, name)).isFile())

const inspect = (name, folder, { version, libraries, traces }) => {
  const files = Object.fromEntries(filesIn(folder).map((file) => [file, readFileSync(join(folder, file), 'latin1')]))
  for (const [file, content] of Object.entries(files)) {
    if (!belongs[name].some((pattern) => pattern.test(file))) throw new Error(`${name}/${file} does not belong into the package`)
    const trace = traces.find((trace) => content.includes(trace))
    if (trace) throw new Error(`${name}/${file} holds ${trace}`)
  }
  const licenses = Object.entries(files).filter(([file]) => file.startsWith('licenses/')).join('\n')
  const missing = libraries.find((library) => !licenses.includes(`## ${library} - `))
  if (missing) throw new Error(`${name} holds no license of ${missing}`)
  if (name !== 'site' && JSON.parse(files['manifest.json']).version !== version) throw new Error(`${name}/manifest.json is not of ${version}`)
  // without it Cloudflare may change a page on the way: it hides mail addresses, and can add scripts
  if (name === 'site' && !files._headers?.includes('no-transform')) throw new Error('site/_headers has to say no-transform')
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

  const libraries = Object.keys(JSON.parse(readFileSync(join(tree, 'package.json'), 'utf8')).dependencies)
  // of a source map, of a gap that the owner has to fill, and of this computer
  const traces = ['sourceMappingURL=', '[OWNER:', homedir(), clone, tree]
  for (const name of Object.keys(belongs)) inspect(name, join(tree, 'build', name), { version, libraries, traces })
  say(await run(tree, 'npx', '--yes', 'web-ext@10.10.0', 'lint', '--no-config-discovery', '--source-dir', 'build/firefox'))

  cpSync(join(tree, 'build/site'), join(out, 'site'), { recursive: true })
  for (const browser of ['chrome', 'firefox']) await run(join(tree, 'build', browser), 'zip', '-qrXD', zip(browser), '.')
  return {
    site: join(out, 'site'),
    files: filesIn(join(out, 'site')),
    chrome: zip('chrome'),
    firefox: zip('firefox'),
    source: zip('source'),
    manifest: JSON.parse(readFileSync(join(tree, 'build/firefox/manifest.json'), 'utf8')),
    description: readFileSync(join(tree, 'store/description.txt'), 'utf8'),
    notes: readFileSync(join(tree, 'store/notes.txt'), 'utf8'),
  }
}

/** Hands everything over before anything is published, so that a refusal comes while nothing has happened yet. */
const publish = async (places) => {
  const missing = []
  for (const place of places) if (place.look && !(await place.look())) missing.push(place)
  for (const { prepare } of missing) await prepare()
  for (const { send } of missing) await send()
}

const release = async (version, isTry, keys, work) => {
  const clone = join(work, 'clone')
  const { isBegun, commit } = await commitOf(version, clone)
  say(`Building ${version} from ${commit}`)
  const it = { version, commit, ...(await packagesOf(version, clone, join(work, 'tree'))) }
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

  if (!isBegun) {
    await run(clone, 'git', 'push', '--quiet', '--atomic', 'origin', 'main', `v${version}`)
    await run(here, 'git', 'pull', '--quiet', '--ff-only', 'origin', 'main')
  }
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
  await release(version, isTry, isTry ? {} : await keysFrom(process.stdin), work)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
