// Small copies of the servers that a release talks to. They take what the documents of the real ones ask for and refuse everything else, and all that
// they remember is in one plain object, so that a test can go on from any moment of it.

import { execFileSync } from 'node:child_process'
import { createHmac, createPublicKey, randomUUID, verify } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type Site = { commit: string; pages: Record<string, string>; headers: string }
type Revision = { state: string; crxVersion: string }
type Operation = { looks: number; status: string; message: string; errorCode: string; errors: null }

export const beginning = () => ({
  github: {} as Record<string, string>,
  cloudflare: { assets: {} as Record<string, string>, live: undefined as Site | undefined },
  chrome: { uploading: false, draft: '', submitted: undefined as Revision | undefined, published: undefined as Revision | undefined },
  edge: { draft: '', inReview: '', published: '', operations: [] as Operation[] },
  mozilla: { uploads: {} as Record<string, { version: string; looks: number }>, versions: {} as Record<string, string | null> },
  /** Every time something was published or handed in for review. */
  sent: [] as string[],
})
export type World = ReturnType<typeof beginning>

export type Keys = {
  cloudflare: { account: string; token: string }
  chrome: { publisher: string; item: string; account: { client_email: string; private_key: string } }
  edge: { product: string; client: string; key: string }
  firefox: { issuer: string; secret: string }
}

type Asked = { method: string; url: URL; headers: Headers; body: Buffer<ArrayBuffer> }
type Answer = { status?: number; headers?: Record<string, string>; body?: unknown }

const no = (status: number, why: string): Answer => ({ status, body: { why } })
const json = ({ body }: Asked) => JSON.parse(body.toString())
const form = ({ body, headers }: Asked) => new Response(body, { headers: { 'content-type': headers.get('content-type')! } }).formData()

const versionIn = (zip: Uint8Array): string => {
  const folder = mkdtempSync(join(tmpdir(), 'vault-zip-'))
  try {
    writeFileSync(join(folder, 'it.zip'), zip)
    return JSON.parse(execFileSync('unzip', ['-p', join(folder, 'it.zip'), 'manifest.json'], { encoding: 'utf8' })).version
  } finally {
    rmSync(folder, { recursive: true })
  }
}

/** What a signed note says, when it is good now and for no longer than its reader allows. */
const claimsOf = (note: string, alg: string, seconds: number, isSigned: (text: Buffer<ArrayBuffer>, mark: Buffer<ArrayBuffer>) => boolean) => {
  const [head, claims, mark] = note.split('.') as [string, string, string]
  const [{ alg: named }, said] = [head, claims].map((part) => JSON.parse(Buffer.from(part, 'base64url').toString()))
  const now = Date.now() / 1000
  const isGood = named === alg && said.iat <= now && said.exp > now && said.exp - said.iat <= seconds
  return isGood && isSigned(Buffer.from(`${head}.${claims}`), Buffer.from(mark, 'base64url')) ? said : undefined
}

const hosts: Record<string, (asked: Asked, world: World, keys: Keys) => Answer | Promise<Answer>> = {
  'api.github.com': ({ url }, { github }) => {
    const commit = url.pathname.match(/^\/repos\/banou26\/vault\/commits\/(\w{40})\/check-runs$/)?.[1]
    if (!commit || url.searchParams.get('check_name') !== 'check') return no(404, 'Not Found')
    // a check takes a while, so the first answer about a commit is that there is none yet
    if (!github[commit]) {
      github[commit] = 'success'
      return { body: { check_runs: [] } }
    }
    return { body: { check_runs: [{ conclusion: github[commit], html_url: 'https://github.com/banou26/vault/actions' }] } }
  },

  'api.cloudflare.com': async (asked, { cloudflare, sent }, { cloudflare: { account, token } }) => {
    const { method, url, headers } = asked
    const project = `/client/v4/accounts/${account}/pages/projects/vault`
    const by = headers.get('authorization')
    const ok = (result: unknown) => ({ body: { success: true, result } })
    if (`${method} ${url.pathname}` === `GET ${project}/upload-token` && by === `Bearer ${token}`) return ok({ jwt: 'for uploads' })
    if (`${method} ${url.pathname}` === 'POST /client/v4/pages/assets/upload' && by === 'Bearer for uploads') {
      for (const { key, value, metadata, base64 } of json(asked)) {
        if (!/^[\da-f]{32}$/.test(key) || !metadata.contentType || !base64) return no(400, 'not an asset')
        cloudflare.assets[key] = value
      }
      return ok({ successful_key_count: json(asked).length, unsuccessful_keys: [] })
    }
    if (`${method} ${url.pathname}` === `POST ${project}/deployments` && by === `Bearer ${token}`) {
      const fields = await form(asked)
      const manifest = Object.entries(JSON.parse(fields.get('manifest') as string)) as [string, string][]
      if (manifest.some(([name, key]) => !name.startsWith('/') || !(key in cloudflare.assets))) return no(400, 'a file is missing')
      cloudflare.live = {
        commit: fields.get('commit_hash') as string,
        pages: Object.fromEntries(manifest.map(([name, key]) => [name, cloudflare.assets[key]!])),
        headers: await (fields.get('_headers') as File).text(),
      }
      sent.push('website')
      return ok({})
    }
    return no(403, 'Authentication error')
  },

  'vault.fkn.app': ({ url }, { cloudflare: { live } }) => {
    if (url.pathname.endsWith('.html')) return { status: 308, headers: { location: `/https://vault.fkn.app${url.pathname.slice(0, -5)}` } }
    const page = live?.pages[url.pathname.replace(/\/$/, '/index.html')] ?? live?.pages[`${url.pathname}.html`]
    if (page === undefined) return no(404, 'nothing here')
    return { headers: { 'content-security-policy': live!.headers.match(/content-security-policy: (.*)/)![1]! }, body: Buffer.from(page, 'base64') }
  },

  'oauth2.googleapis.com': (asked, _, { chrome: { account } }) => {
    const fields = new URLSearchParams(asked.body.toString())
    const signer = createPublicKey(account.private_key)
    const claims = claimsOf(fields.get('assertion')!, 'RS256', 3600, (text, mark) => verify('sha256', text, signer, mark))
    const isRight =
      claims?.iss === account.client_email &&
      claims.aud === 'https://oauth2.googleapis.com/token' &&
      claims.scope === 'https://www.googleapis.com/auth/chromewebstore' &&
      fields.get('grant_type') === 'urn:ietf:params:oauth:grant-type:jwt-bearer'
    return isRight ? { body: { access_token: 'for Chrome', expires_in: 3599, token_type: 'Bearer' } } : no(400, 'invalid_grant')
  },

  'chromewebstore.googleapis.com': (asked, { chrome, sent }, { chrome: { publisher, item } }) => {
    if (asked.headers.get('authorization') !== 'Bearer for Chrome') return no(401, 'UNAUTHENTICATED')
    const what = `/v2/publishers/${publisher}/items/${item}`
    const shown = (revision?: Revision) =>
      revision && { state: revision.state, distributionChannels: [{ deployPercentage: 100, crxVersion: revision.crxVersion }] }
    switch (`${asked.method} ${asked.url.pathname}`) {
      case `GET ${what}:fetchStatus`: {
        const lastAsyncUploadState = chrome.uploading ? 'IN_PROGRESS' : 'SUCCEEDED'
        chrome.uploading = false
        const { submitted, published } = chrome
        return { body: { submittedItemRevisionStatus: shown(submitted), publishedItemRevisionStatus: shown(published), lastAsyncUploadState } }
      }
      case `POST /upload${what}:upload`:
        if (chrome.submitted?.state === 'PENDING_REVIEW') return no(400, 'an item in review cannot be updated')
        chrome.draft = versionIn(asked.body)
        chrome.uploading = true
        return { body: { uploadState: 'UPLOAD_IN_PROGRESS' } }
      case `POST ${what}:publish`:
        if (!chrome.draft || chrome.uploading) return no(400, 'there is nothing to publish')
        chrome.submitted = { state: 'PENDING_REVIEW', crxVersion: chrome.draft }
        chrome.draft = ''
        sent.push('chrome')
        return { body: { state: 'PENDING_REVIEW' } }
      default:
        return no(404, 'NOT_FOUND')
    }
  },

  'api.addons.microsoftedge.microsoft.com': (asked, { edge, sent }, { edge: { product, client, key } }) => {
    if (asked.headers.get('authorization') !== `ApiKey ${key}` || asked.headers.get('x-clientid') !== client) return no(401, 'Unauthorized')
    const submissions = `/v1/products/${product}/submissions`
    const begin = (message: string, errorCode = '') => {
      edge.operations.push({ looks: 0, status: errorCode ? 'Failed' : 'Succeeded', message, errorCode, errors: null })
      return { status: 202, headers: { location: String(edge.operations.length - 1) } }
    }
    switch (`${asked.method} ${asked.url.pathname}`) {
      case `POST ${submissions}/draft/package`:
        edge.draft = versionIn(asked.body)
        return begin('Successfully updated package to it.zip')
      case `POST ${submissions}`:
        if (!json(asked).notes) return no(400, 'no notes')
        if (edge.inReview) return begin("Can't publish extension as your extension submission is in progress.", 'InProgressSubmission')
        if (edge.draft === edge.published) return begin("Can't publish extension since there are no updates.", 'NoModulesUpdated')
        edge.inReview = edge.draft
        sent.push('edge')
        return begin('Successfully created submission with ID 1')
      default: {
        const id = asked.url.pathname.match(/\/operations\/(\d+)$/)?.[1]
        const operation = edge.operations[Number(id ?? -1)]
        if (!operation) return no(404, 'no such operation')
        const { looks, ...result } = operation
        operation.looks++
        return { body: looks ? { id, ...result } : { id, status: 'InProgress', message: null, errorCode: null, errors: null } }
      }
    }
  },

  'addons.mozilla.org': async (asked, { mozilla, sent }, { firefox: { issuer, secret } }) => {
    const { method, url, headers } = asked
    const claims = claimsOf(headers.get('authorization')!.replace(/^JWT /, ''), 'HS256', 300, (text, mark) =>
      createHmac('sha256', secret).update(text).digest().equals(mark),
    )
    if (claims?.iss !== issuer || !claims.jti) return no(401, 'Error decoding signature')
    const [, , , , kind, id, , named] = url.pathname.split('/') as string[]
    const version = named?.slice(1) ?? ''
    if (kind === 'upload' && method === 'POST') {
      const fields = await form(asked)
      const zip = fields.get('upload') as File
      if (fields.get('channel') !== 'listed' || !zip.name.endsWith('.zip')) return no(400, 'not an upload')
      const uuid = randomUUID()
      mozilla.uploads[uuid] = { version: versionIn(await zip.bytes()), looks: 0 }
      return { status: 201, body: { uuid, processed: false } }
    }
    if (kind === 'upload') {
      const processed = mozilla.uploads[id!]!.looks++ > 0
      return { body: { uuid: id, processed, valid: processed, validation: processed ? { messages: [] } : null } }
    }
    if (method === 'PUT' && id === 'vault@fkn.app') {
      const { version: made, categories, ...listing } = json(asked)
      const upload = mozilla.uploads[made.upload]
      if (!upload || upload.looks < 2 || made.license !== 'MIT' || !made.approval_notes) return no(400, 'not a version')
      if (!categories.length || ['name', 'summary', 'description'].some((name) => !listing[name]['en-US'])) return no(400, 'not a listing')
      if (upload.version in mozilla.versions) return no(409, `Version ${upload.version} already exists.`)
      mozilla.versions[upload.version] = null
      sent.push('firefox')
      return { body: {} }
    }
    if (!(version in mozilla.versions)) return no(404, 'Not found.')
    if (method === 'PATCH') {
      const source = (await form(asked)).get('source') as File
      if (!source.name.endsWith('.zip')) return no(400, 'not an archive')
      mozilla.versions[version] = source.name
    }
    return { body: { version, source: mozilla.versions[version], file: { status: 'unreviewed' } } }
  },
}

/** Sees each request before it is answered, and may answer in another way. `lost` cuts the line. `kill` ends the command. */
export type Meet = (url: string, answer: () => Promise<Answer>, kill: () => void) => Promise<Answer | 'lost'>

/** Serves `https://<host>/<path>` as `/https://<host>/<path>`. */
export const serve = async (world: World, keys: Keys, meet: Meet, kill: () => void) => {
  const server = createServer(async (request, response) => {
    const body = Buffer.concat(await Array.fromAsync(request))
    const url = new URL(request.url!.slice(1))
    const asked = { method: request.method!, url, headers: new Headers(request.headers as Record<string, string>), body }
    const answer = await meet(`${request.method} ${url}`, async () => hosts[url.host]!(asked, world, keys), kill)
    if (answer === 'lost') return void request.socket.destroy()
    const { status = 200, headers = {}, body: said } = answer
    response.writeHead(status, { connection: 'keep-alive', ...headers }).end(said instanceof Buffer ? said : JSON.stringify(said ?? null))
  })
  // closes a silent line without a word, as every server does sooner or later: a build takes longer than that
  server.keepAliveTimeout = 100
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}
