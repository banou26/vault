import { execFileSync, spawn } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll, expect, test, vi } from 'vitest'

import { beginning, type Keys, type Meet, serve, type World } from './stand-ins'

// nearly every test runs the whole command, with git and npm, which takes some seconds each time on a busy computer
vi.setConfig({ testTimeout: 200_000 })

const root = fileURLToPath(new URL('../..', import.meta.url))

const keys: Keys = {
  cloudflare: { account: '0123456789abcdef0123456789abcdef', token: 'secret-of-cloudflare' },
  chrome: {
    publisher: 'made-up-publisher',
    item: 'made-up-item',
    account: {
      client_email: 'release@made-up.example',
      private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    },
  },
  firefox: { issuer: 'user:1:1', secret: 'secret-of-mozilla' },
}
const secrets = [keys.cloudflare.token, keys.firefox.secret, ...keys.chrome.account.private_key.split('\n').slice(1, -2)]

/** Builds at once what the real project builds in seconds: a website, and an extension for two browsers. `more.json` adds to it. */
const build = `
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const license = '## made-up-library - 1.0.0 (MIT)'
const manifest = JSON.stringify({ name: 'Vault', description: 'Made up.', version, browser_specific_settings: { gecko: { id: 'vault@fkn.app' } } })
const files = {
  'site/_headers': "/*\\n  content-security-policy: default-src 'none'\\n  cache-control: no-transform\\n",
  'site/index.html': '<meta name="version" content="' + version + '"><script src="/assets/index.js"></script>',
  'site/assets/index.js': 'start()',
  'site/privacy/index.html': 'Privacy',
  'site/404.html': 'Not here',
  'site/licenses/client.txt': license,
  'chrome/manifest.json': manifest,
  'chrome/page.js': 'page()',
  'chrome/licenses/client.txt': license,
  'firefox/manifest.json': manifest,
  'firefox/page.js': 'page()',
  'firefox/licenses/client.txt': license,
  ...JSON.parse(readFileSync('more.json', 'utf8')),
}
for (const [name, content] of Object.entries(files)) {
  mkdirSync(dirname('build/' + name), { recursive: true })
  writeFileSync('build/' + name, content.replace('<its folder>', process.cwd()))
}
`
const project = { name: 'made-up', version: '0.0.0', dependencies: { 'made-up-library': 'file:library' } }

const all = mkdtempSync(join(tmpdir(), 'vault-release-'))
const home = join(all, 'home')
const env = { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: join(home, 'gitconfig'), PATH: `${join(all, 'bin')}:${process.env.PATH}` }
const git = (folder: string, ...args: string[]) => execFileSync('git', args, { cwd: folder, env, encoding: 'utf8' }).trim()

const write = (folder: string, files: Record<string, string>) => {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true })
    writeFileSync(join(folder, name), content)
  }
}
const commit = (folder: string, files: Record<string, string>) => {
  write(folder, files)
  git(folder, 'add', '.')
  git(folder, 'commit', '--quiet', '--message', 'change')
}

/** GitHub's own program, signed in: `gh api <path>`. */
const gh = `#!/usr/bin/env node
fetch(process.env.STAND_INS + '/https://api.github.com/' + process.argv[3], { headers: { authorization: 'Bearer made-up' } }).then(async (answer) => {
  console.log(await answer.text())
  process.exitCode = answer.ok ? 0 : 1
})
`

beforeAll(() => {
  const packages = {
    '': project,
    library: { name: 'made-up-library', version: '1.0.0' },
    'node_modules/made-up-library': { resolved: 'library', link: true },
  }
  write(all, {
    'home/gitconfig': '[user]\n  name = Somebody\n  email = somebody@made-up.example\n[init]\n  defaultBranch = main\n',
    'start/.gitignore': 'node_modules\nbuild/\n',
    'bin/gh': gh,
  })
  chmodSync(join(all, 'bin/gh'), 0o755)
  cpSync(join(root, 'scripts'), join(all, 'start/scripts'), { recursive: true })
  git(join(all, 'start'), 'init', '--quiet')
  commit(join(all, 'start'), {
    'package.json': JSON.stringify({ ...project, private: true, type: 'module', scripts: { build: 'node build.mjs' } }),
    'package-lock.json': JSON.stringify({ name: project.name, version: project.version, lockfileVersion: 3, packages }),
    'library/package.json': JSON.stringify(packages.library),
    'build.mjs': build,
    'more.json': '{}',
    'store/description.txt': 'What it does.',
    'store/notes.txt': 'How to try it.',
  })
  git(all, 'clone', '--quiet', '--bare', 'start', 'origin')
})
afterAll(() => rmSync(all, { recursive: true, force: true }))

/** A checkout with its origin and the servers of the stores, all as they were at some moment. */
const computer = (world: World = beginning(), before = join(all, 'origin')) => {
  const folder = mkdtempSync(join(all, 'computer-'))
  const [origin, checkout, temporary] = [join(folder, 'origin'), join(folder, 'vault'), join(folder, 'tmp')] as const
  cpSync(before, origin, { recursive: true })
  git(folder, 'clone', '--quiet', origin, checkout)
  mkdirSync(temporary)
  const leftovers = () => readdirSync(temporary).filter((name) => name.startsWith('vault-'))

  const release = async (
    args = ['0.1.0'],
    { input = JSON.stringify(keys), meet = (_, answer) => answer() }: { input?: string | Promise<string>, meet?: Meet } = {},
  ) => {
    const before = leftovers()
    const server = await serve(world, keys, meet, () => child.kill('SIGKILL'))
    const child = spawn(process.execPath, ['--import', join(root, 'tests/release/redirect.mjs'), 'scripts/release.mjs', ...args], {
      cwd: checkout,
      env: { ...env, STAND_INS: server.address, TMPDIR: temporary },
    })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => (output += text))
    Promise.resolve(input).then((input) => child.stdin.end(input))
    const code = await new Promise<number | null>((resolve) => child.on('close', resolve))
    server.close()
    for (const secret of secrets) expect(output).not.toContain(secret)
    if (code !== null) expect(leftovers()).toEqual(before)
    return { code, output }
  }
  return { world, origin, checkout, release }
}

const expectReleased = ({ world, origin }: ReturnType<typeof computer>) => {
  expect(world.sent).toEqual(['website', 'chrome', 'firefox'])
  expect(git(origin, 'log', '--format=%s', 'main')).toBe('chore: 🔖release 0.1.0\nchange')
  expect(git(origin, 'rev-parse', 'v0.1.0^{commit}')).toBe(git(origin, 'rev-parse', 'main'))
  expect(world.cloudflare.live!.commit).toBe(git(origin, 'rev-parse', 'main'))
  expect(world.mozilla.versions).toEqual({ '0.1.0': 'vault-0.1.0-source.zip' })
}

test('publishes a version everywhere, goes on from wherever it was stopped, and does nothing twice', async () => {
  const moments: { after: string; world: World; origin: string }[] = []
  const first = computer()
  const { code, output } = await first.release(undefined, {
    meet: async (url, answer) => {
      const said = await answer()
      // what only asks leaves nothing behind. GitHub is asked before and after the version is pushed
      if (!url.startsWith('GET') || url.includes('api.github.com')) {
        const origin = join(all, `moment-${moments.length}`)
        cpSync(first.origin, origin, { recursive: true })
        moments.push({ after: url, world: structuredClone(first.world), origin })
      }
      return said
    },
  })
  expect(output.split('\n').slice(-5)).toEqual([
    'Website: 0.1.0 is at https://vault.fkn.app',
    'Chrome: 0.1.0 is PENDING_REVIEW',
    'Edge: by hand, build/release/vault-0.1.0-chrome.zip to https://partner.microsoft.com/dashboard/microsoftedge',
    'Firefox: 0.1.0 is unreviewed',
    '',
  ])
  expect(code).toBe(0)
  expectReleased(first)
  expect(git(first.checkout, 'rev-parse', 'HEAD')).toBe(git(first.origin, 'rev-parse', 'main'))
  const packed = execFileSync('unzip', ['-Z1', join(first.checkout, 'build/release/vault-0.1.0-chrome.zip')], { encoding: 'utf8' })
  expect(packed.trim().split('\n').toSorted()).toEqual(['licenses/client.txt', 'manifest.json', 'page.js'])

  expect((await first.release()).code).toBe(0)
  expectReleased(first)

  expect(moments.length).toBeGreaterThan(10)
  for (const { after, world, origin } of moments) {
    const again = computer(world, origin)
    const { code, output } = await again.release()
    expect({ after, code, output }).toMatchObject({ code: 0 })
    expectReleased(again)
  }
})

test('tries a version without sending anything', async () => {
  const { world, origin, release } = computer()
  const asked = new Set<string>()
  const { code, output } = await release(['0.1.0', '--try'], {
    input: '',
    meet: (url, answer) => {
      asked.add(new URL(url.split(' ')[1]!).host)
      return answer()
    },
  })
  expect(output.split('\n').slice(-5)).toEqual([
    'Website: build/release/site to https://dash.cloudflare.com',
    'Chrome: build/release/vault-0.1.0-chrome.zip to https://chrome.google.com/webstore/devconsole',
    'Edge: build/release/vault-0.1.0-chrome.zip to https://partner.microsoft.com/dashboard/microsoftedge',
    'Firefox: build/release/vault-0.1.0-firefox.zip and build/release/vault-0.1.0-source.zip to https://addons.mozilla.org/developers',
    '',
  ])
  expect(code).toBe(0)
  expect([...asked]).toEqual(['api.github.com'])
  expect(world.sent).toEqual([])
  expect(git(origin, 'log', '--all', '--format=%s')).toBe('change')
  expect(git(origin, 'tag')).toBe('')
})

test('leaves a place without its key to be done by hand', async () => {
  const { world, release } = computer()
  const { code, output } = await release(undefined, { input: JSON.stringify({ cloudflare: keys.cloudflare, firefox: keys.firefox }) })
  expect(output).toContain('Chrome: by hand, build/release/vault-0.1.0-chrome.zip to https://chrome.google.com/webstore/devconsole\n')
  expect(code).toBe(0)
  expect(world.sent).toEqual(['website', 'firefox'])
})

type Computer = ReturnType<typeof computer>
const change = ({ checkout }: Computer, files: Record<string, string>) => {
  commit(checkout, files)
  git(checkout, 'push', '--quiet')
}
const more = (files: Record<string, string>) => (it: Computer) => change(it, { 'more.json': JSON.stringify(files) })
const headers = "/*\n  content-security-policy: default-src 'none'\n"

test.each<[why: string, words: string, before: (it: Computer) => void, args?: string[], input?: string]>([
  ['a version that is none', 'node scripts/release.mjs 0.1.0 [--try]', () => {}, ['0.1']],
  ['a word that it does not know', 'node scripts/release.mjs 0.1.0 [--try]', () => {}, ['0.1.0', '--tyr']],
  ['no keys', 'The keys have to come as JSON', () => {}, ['0.1.0'], ''],
  ['keys that cannot be read', 'The keys have to come as JSON', () => {}, ['0.1.0'], `${secrets[0]} ${secrets[1]}`],
  [
    'the two keys of Cloudflare mixed up',
    'cloudflare.account has to be the Account ID',
    () => {},
    ['0.1.0'],
    JSON.stringify({ cloudflare: { account: keys.cloudflare.token, token: keys.cloudflare.account } }),
  ],
  ['a change that is not committed', 'Something here is not committed', ({ checkout }) => write(checkout, { 'new.txt': '' })],
  ['a commit that is not pushed', 'not the newest commit of main', ({ checkout }) => commit(checkout, { 'new.txt': '' })],
  [
    'a commit that is not pulled',
    'not the newest commit of main',
    (it) => {
      change(it, { 'new.txt': '' })
      git(it.checkout, 'reset', '--quiet', '--hard', 'HEAD~1')
    },
  ],
  [
    'a newer version',
    'v0.10.0 is newer',
    ({ checkout }) => {
      for (const tag of ['v0.9.0', 'v0.10.0']) git(checkout, 'tag', tag)
      git(checkout, 'push', '--quiet', '--tags')
    },
    ['0.9.0'],
  ],
  [
    'a tag that stands on nothing of main',
    "tag 'v0.1.0' already exists",
    (it) => {
      commit(it.checkout, { 'new.txt': '' })
      git(it.checkout, 'tag', 'v0.1.0')
      git(it.checkout, 'push', '--quiet', '--tags')
      git(it.checkout, 'reset', '--quiet', '--hard', 'HEAD~1')
    },
  ],
  [
    'a commit that came to main meanwhile',
    'failed to push',
    ({ origin }) => writeFileSync(join(origin, 'hooks/update'), '#!/bin/sh\n[ "$1" != refs/heads/main ]\n', { mode: 0o755 }),
  ],
  ['a red check', 'is not green: failure', ({ world, checkout }) => (world.github[git(checkout, 'rev-parse', 'HEAD')] = 'failure')],
  ['a build that fails', 'npm run build', (it) => change(it, { 'more.json': 'no JSON' })],
  ['a source map', 'chrome/page.js.map does not belong', more({ 'chrome/page.js.map': '{}' })],
  ['a file beside the pages', 'site/notes.txt does not belong', more({ 'site/notes.txt': '' })],
  ['the address of a source map', 'firefox/page.js holds sourceMappingURL=', more({ 'firefox/page.js': 'page() //# sourceMappingURL=page.js.map' })],
  ['a path of this computer', `site/privacy/index.html holds ${home}`, more({ 'site/privacy/index.html': `${home}/page.ts` })],
  ['a path of the build', 'chrome/page.js holds /', more({ 'chrome/page.js': '<its folder>/page.ts' })],
  ['a website that may be changed on the way', 'site/_headers has to say no-transform', more({ 'site/_headers': headers })],
  ['a website that does not say its version', 'site/index.html is not of 0.1.0', more({ 'site/index.html': 'Vault' })],
  ['another version', 'chrome/manifest.json is not of 0.1.0', more({ 'chrome/manifest.json': '{ "version": "0.0.9" }' })],
  ['a library without its license', 'firefox holds no license of made-up-library', more({ 'firefox/licenses/client.txt': '# Licenses' })],
])('stops at %s before anything leaves', async (_, words, before, args, input) => {
  const it = computer()
  before(it)
  const tags = git(it.origin, 'tag')
  const { code, output } = await it.release(args, { input })
  expect(output).toContain(words)
  expect(code).toBe(1)
  expect(it.world).toMatchObject({ ...beginning(), github: {} })
  expect(git(it.origin, 'tag')).toBe(tags)
})

test('reads the keys only once the build is through, whose programs could take them', { timeout: 60_000 }, async () => {
  const { checkout, release } = computer()
  const packed = vi.waitFor(() => statSync(join(checkout, 'build/release/vault-0.1.0-firefox.zip')), { timeout: 60_000 })
  expect((await release(undefined, { input: packed.then(() => JSON.stringify(keys)) })).code).toBe(0)
})

const refuse = (part: string, body: unknown, status = 200): Meet => async (url, answer) => (url.includes(part) ? { status, body } : answer())
test.each<[who: string, words: string, meet: Meet, before?: (world: World) => void]>([
  ['Cloudflare', 'api.cloudflare.com says 403: {"why":"no"}', refuse('/upload-token', { why: 'no' }, 403)],
  ['Cloudflare, for one file,', 'Cloudflare lost 1 of 5 files', refuse('/pages/assets/upload', { result: { unsuccessful_keys: ['one'] } })],
  ['Google', 'oauth2.googleapis.com says 400', refuse('oauth2', { error: 'invalid_grant' }, 400)],
  [
    'Chrome, with a version in review',
    'an item in review cannot be updated',
    (_, answer) => answer(),
    ({ chrome }) => (chrome.submitted = { state: 'PENDING_REVIEW', crxVersion: '0.0.9' }),
  ],
  ['Chrome, after a while', 'The upload to Chrome is FAILED', refuse(':upload', { uploadState: 'FAILED' })],
  [
    'Mozilla',
    'Mozilla does not take the package: [{"message":"why"}]',
    refuse('GET https://addons.mozilla.org/api/v5/addons/upload/', { processed: true, valid: false, validation: { messages: [{ message: 'why' }] } }),
  ],
  [
    'Mozilla, which has a higher version since a rollback,',
    'Version 0.1.0 must be greater than 0.2.0.',
    (_, answer) => answer(),
    ({ mozilla }) => (mozilla.versions['0.2.0'] = 'vault-0.2.0-source.zip'),
  ],
])('publishes nothing anywhere when %s refuses', async (_, words, meet, before) => {
  const it = computer()
  before?.(it.world)
  const { code, output } = await it.release(undefined, { meet })
  expect(output).toContain(words)
  expect(output).toContain('Website: 0.1.0 is not there as it should be\n')
  expect(code).toBe(1)
  expect(it.world.sent).toEqual([])
})

test('does not say a key that cannot be sent because a line break is in it', async () => {
  const token = `${keys.cloudflare.token}\n${keys.cloudflare.token}`
  const { code, output } = await computer().release(undefined, { input: JSON.stringify({ cloudflare: { ...keys.cloudflare, token } }) })
  expect(output).toContain('No answer from api.cloudflare.com: TypeError')
  expect(code).toBe(1)
})

test('publishes nothing before GitHub has checked the new commit, and then that one, whatever came to main since', async () => {
  const it = computer()
  const commits = new Set<string>()
  const { code, output } = await it.release(undefined, {
    meet: async (url, answer) => {
      const commit = url.match(/head_sha=(\w+)/)?.[1]
      if (commit) commits.add(commit)
      return commit && commits.size > 1 ? { body: { workflow_runs: [{ conclusion: 'cancelled', html_url: 'there' }] } } : answer()
    },
  })
  const begun = git(it.origin, 'rev-parse', 'v0.1.0^{commit}')
  expect(output).toContain(`GitHub's check of ${begun} is not green: cancelled, there`)
  expect(code).toBe(1)
  expect(it.world.sent).toEqual([])

  change(it, { 'new.txt': '' })
  expect((await it.release()).output).toContain('Going on with 0.1.0 as it was begun. Later commits of main are not in it\n')
  expect(it.world.cloudflare.live!.commit).toBe(begun)
})

test('releases the next version over the one before, also when only a header is new, and then not the one before again', async () => {
  const it = computer()
  await it.release()
  Object.assign(it.world.chrome, { submitted: undefined, published: it.world.chrome.submitted })
  more({ 'site/_headers': `${headers}  cache-control: no-transform\n  x-frame-options: DENY\n` })(it)
  expect((await it.release(['0.1.1'])).code).toBe(0)
  const sent = ['website', 'chrome', 'firefox', 'website', 'chrome', 'firefox']
  expect(it.world.sent).toEqual(sent)
  expect(it.world.cloudflare.live!.headers).toContain('x-frame-options')

  expect((await it.release()).code).toBe(1)
  expect(it.world.sent).toEqual(sent)
})

test.each<[what: string, path: string, change: (page: Buffer) => string | Buffer, headers: Record<string, string>]>([
  ['with something added', '', (page) => `${page}<script>more()</script>`, { 'content-security-policy': "default-src 'none'" }],
  ['with something added to another page', 'privacy/', (page) => `${page}<script>more()</script>`, {}],
  ['without its rules', '', (page) => page, {}],
  ['with other rules', '', (page) => page, { 'content-security-policy': "default-src 'self'" }],
])('goes on to no store when the website comes %s', async (_, path, change, headers) => {
  const { world, release } = computer()
  const { code, output } = await release(undefined, {
    meet: async (url, answer) => {
      const said = await answer()
      return url === `GET https://vault.fkn.app/${path}` && said.body instanceof Buffer ? { headers, body: Buffer.from(change(said.body)) } : said
    },
  })
  expect(output).toContain('Website: 0.1.0 is not there as it should be\n')
  expect(output).toContain('The website is not through after 10 minutes')
  expect(code).toBe(1)
  expect(world.sent).toEqual(['website'])
})

test('says what is where when an answer is lost, and does not ask for the same thing again', async () => {
  const it = computer()
  const { code, output } = await it.release(undefined, {
    meet: async (url, answer) => {
      const said = await answer()
      return url.endsWith(':publish') ? 'lost' : said
    },
  })
  expect(output.split('\n').slice(-6)).toEqual([
    'Website: 0.1.0 is at https://vault.fkn.app',
    'Chrome: 0.1.0 is PENDING_REVIEW',
    expect.stringMatching(/^Edge: by hand, /),
    'Firefox: 0.1.0 is not there as it should be',
    expect.stringMatching(/^No answer from chromewebstore\.googleapis\.com: /),
    '',
  ])
  expect(code).toBe(1)
  expect((await it.release()).code).toBe(0)
  expectReleased(it)
})

test('goes on after it was killed', async () => {
  const it = computer()
  const { code } = await it.release(undefined, {
    meet: async (url, answer, kill) => {
      const said = await answer()
      if (url.startsWith('PUT')) kill()
      return said
    },
  })
  expect(code).toBe(null)
  expect(it.world.mozilla.versions).toEqual({ '0.1.0': null })
  expect((await it.release()).code).toBe(0)
  expectReleased(it)
})
