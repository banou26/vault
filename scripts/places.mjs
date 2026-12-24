// The places that the command sends a version to. Each of them can
//   look      say what is there, once this version is
//   prepare   hand the files over, which publishes nothing yet
//   send      publish them, or ask for the review that does

import { createHash, createHmac, randomUUID, sign } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

/** `by` holds the headers that say who asks. An error about one of them would quote the key, so its name has to do. */
const reach = (url, { headers, ...options } = {}, by) =>
  fetch(url, { signal: AbortSignal.timeout(120_000), ...options, headers: { ...headers, ...by } }).catch((error) => {
    throw new Error(`No answer from ${new URL(url).host}: ${error.cause?.message ?? error.name}`)
  })

/** The JSON of a yes, or nothing for the status `none`, which says that there is no such thing. All else ends the release, with the server's words. */
export const read = async (url, options, by, none) => {
  const answer = await reach(url, options, by)
  if (answer.status === none) return undefined
  if (!answer.ok) throw new Error(`${new URL(url).host} says ${answer.status}: ${await answer.text()}`)
  return answer.json()
}

export const until = async (what, look, seconds = 5, times = 120) => {
  for (let turn = 0; turn < times; turn++) {
    const found = await look()
    if (found) return found
    await sleep(seconds * 1000)
  }
  throw new Error(`${what} is not through after ${(seconds * times) / 60} minutes. Start again later`)
}

const json = (body, method = 'POST') => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

const file = (path) => new File([readFileSync(path)], basename(path))

const form = (fields, method = 'POST') => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.append(name, value)
  return { method, body }
}

/** A signed note that says who asks, good for four minutes. Mozilla takes none that is good for more than five. */
const note = (alg, claims, sign) => {
  const now = Math.floor(Date.now() / 1000)
  const parts = [{ alg, typ: 'JWT' }, { ...claims, iat: now, exp: now + 240 }]
  const text = parts.map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.')
  return `${text}.${sign(Buffer.from(text)).toString('base64url')}`
}

const types = {
  css: 'text/css',
  html: 'text/html',
  js: 'application/javascript',
  png: 'image/png',
  svg: 'image/svg+xml',
  txt: 'text/plain',
  webmanifest: 'application/manifest+json',
}

/**
 * https://developers.cloudflare.com/pages/configuration/api/#direct-upload-via-api. Its own program for this, `wrangler`, takes the token from the
 * environment, which other programs can read.
 */
export const website = ({ version, commit, site }, { account, token }) => {
  // Cloudflare repeats the address in an error, and with the two mixed up the token would stand in it
  if (!/^[\da-f]{32}$/.test(account)) throw new Error('cloudflare.account has to be the Account ID of Cloudflare')
  const api = 'https://api.cloudflare.com/client/v4'
  const project = `${api}/accounts/${account}/pages/projects/vault`
  const headers = readFileSync(join(site, '_headers'), 'utf8')
  const files = readdirSync(site, { recursive: true }).filter((name) => statSync(join(site, name)).isFile())
  const pages = ['index.html', ...files.filter((name) => !['index.html', '_headers'].includes(name))].map((name) => {
    const kind = extname(name).slice(1)
    if (!types[kind]) throw new Error(`Cloudflare has to be told the type of ${name}: scripts/places.mjs`)
    const value = readFileSync(join(site, name), 'base64')
    const key = createHash('sha256').update(value + kind).digest('hex').slice(0, 32)
    return { name, asset: { key, value, metadata: { contentType: types[kind] }, base64: true } }
  })
  const call = async (url, options, by = token) => (await read(url, options, { authorization: `Bearer ${by}` })).result

  /** Compares every byte. The start page comes first: only once it is the new one may the files that it names be asked for. */
  const look = async () => {
    for (const { name, asset } of pages) {
      const answer = await reach(`https://vault.fkn.app/${name.replace(/(^|\/)index\.html$/, '$1')}`)
      if (Buffer.from(await answer.arrayBuffer()).toString('base64') !== asset.value) return
      const policy = answer.headers.get('content-security-policy')
      if (name === 'index.html' && !(policy && headers.includes(policy))) return
    }
    return `${version} is at https://vault.fkn.app`
  }

  return {
    look,
    prepare: async () => {
      const { jwt } = await call(`${project}/upload-token`)
      const { unsuccessful_keys: lost } = await call(`${api}/pages/assets/upload`, json(pages.map(({ asset }) => asset)), jwt)
      // says yes all the same, and would answer 500 for those files
      if (lost.length) throw new Error(`Cloudflare lost ${lost.length} of ${pages.length} files`)
    },
    send: async () => {
      const manifest = JSON.stringify(Object.fromEntries(pages.map(({ name, asset }) => [`/${name}`, asset.key])))
      await call(`${project}/deployments`, form({ manifest, commit_hash: commit, _headers: file(join(site, '_headers')) }))
      await until('The website', look)
    },
  }
}

/** https://developer.chrome.com/docs/webstore/using-api */
export const chrome = ({ version, chrome }, { publisher, item, account }) => {
  const api = 'https://chromewebstore.googleapis.com'
  const path = `v2/publishers/${publisher}/items/${item}`
  const google = 'https://oauth2.googleapis.com/token'
  let token
  const call = async (url, options) => {
    token ??= await read(google, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: note('RS256', { iss: account.client_email, scope: 'https://www.googleapis.com/auth/chromewebstore', aud: google }, (text) =>
          sign('sha256', text, account.private_key),
        ),
      }),
    })
    return read(url, options, { authorization: `Bearer ${token.access_token}` })
  }
  const status = () => call(`${api}/${path}:fetchStatus`)

  return {
    look: async () => {
      const { submittedItemRevisionStatus: submitted, publishedItemRevisionStatus: published } = await status()
      const found = [submitted, published].find((revision) => revision?.distributionChannels?.some(({ crxVersion }) => crxVersion === version))
      return found && `${version} is ${found.state}`
    },
    prepare: async () => {
      const { uploadState } = await call(`${api}/upload/${path}:upload`, { method: 'POST', body: readFileSync(chrome) })
      const state = await until('The upload to Chrome', async () => {
        const state = uploadState.endsWith('IN_PROGRESS') ? (await status()).lastAsyncUploadState : uploadState
        return !state?.endsWith('IN_PROGRESS') && state
      })
      if (state !== 'SUCCEEDED') throw new Error(`The upload to Chrome is ${state}`)
    },
    send: () => call(`${api}/${path}:publish`, json({})),
  }
}

/** https://mozilla.github.io/addons-server/topics/api/addons.html */
export const firefox = ({ version, firefox, source, manifest, description, notes }, { issuer, secret }) => {
  const api = 'https://addons.mozilla.org/api/v5/addons'
  const addon = `${api}/addon/${manifest.browser_specific_settings.gecko.id}/`
  const place = `${addon}versions/v${version}/`
  const by = () => ({
    authorization: `JWT ${note('HS256', { iss: issuer, jti: randomUUID() }, (text) => createHmac('sha256', secret).update(text).digest())}`,
  })
  const text = (words) => ({ 'en-US': words })
  const listing = {
    name: text(manifest.name),
    summary: text(manifest.description),
    description: text(description),
    categories: ['privacy-security'],
    homepage: text('https://vault.fkn.app'),
    support_url: text('https://github.com/horionsoftware/vault/issues'),
  }
  let known
  let there
  let upload

  return {
    look: async () => {
      known = await read(addon, {}, by(), 404)
      there = known && (await read(place, {}, by(), 404))
      return there?.source ? `${version} is ${there.file.status}` : undefined
    },
    prepare: async () => {
      if (there) return
      upload = (await read(`${api}/upload/`, form({ upload: file(firefox), channel: 'listed' }), by())).uuid
      // the full check also says what would otherwise only come at the very end, such as that the number is too low for this add-on
      const check = `${api}/upload/${upload}/?full_check=true${known ? `&addon=${known.id}` : ''}`
      const { valid, validation } = await until("Mozilla's check", async () => {
        const result = await read(check, {}, by())
        return result.processed && result
      })
      if (!valid) throw new Error(`Mozilla does not take the package: ${JSON.stringify(validation.messages)}`)
    },
    send: async () => {
      // makes the add-on too, when it is the first version
      if (!there) await read(addon, json({ ...listing, version: { upload, license: 'MIT', approval_notes: notes } }, 'PUT'), by())
      // the call that makes a version takes no file with it
      await read(place, form({ source: file(source) }, 'PATCH'), by())
    },
  }
}
