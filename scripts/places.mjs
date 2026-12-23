// The four places a version goes to. Each of them can
//   look      say what is there, once this version is
//   prepare   hand the files over, which publishes nothing yet
//   send      publish them, or ask for the review that does

import { createHash, createHmac, randomUUID, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

/** `by` holds the headers that say who asks. An error about one of them would quote the key, so its name has to do. */
const reach = (url, { headers, ...options } = {}, by) =>
  fetch(url, { signal: AbortSignal.timeout(120_000), ...options, headers: { ...headers, ...by } }).catch((error) => {
    throw new Error(`No answer from ${new URL(url).host}: ${error.cause?.message ?? error.name}`)
  })

/** Everything but a yes ends the release, with the words of the server. */
const ask = async (...request) => {
  const answer = await reach(...request)
  if (!answer.ok) throw new Error(`${new URL(request[0]).host} says ${answer.status}: ${await answer.text()}`)
  return answer
}

export const read = async (...request) => (await ask(...request)).json()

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
export const website = ({ version, commit, site, files }, { account, token }) => {
  const api = 'https://api.cloudflare.com/client/v4'
  const project = `${api}/accounts/${account}/pages/projects/vault`
  const headers = readFileSync(join(site, '_headers'), 'utf8')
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

export const edge = ({ version, chrome, notes }, { product, client, key }) => {
  const submissions = `https://api.addons.microsoftedge.microsoft.com/v1/products/${product}/submissions`
  const by = { authorization: `ApiKey ${key}`, 'x-clientid': client }
  /** Edge does not say which version it has, only how the last step went. */
  let now
  const step = async (path, options) => {
    const id = (await ask(`${submissions}${path}`, options, by)).headers.get('location')
    const result = await until('Edge', async () => {
      const result = await read(`${submissions}${path}/operations/${id}`, {}, by)
      return result.status !== 'InProgress' && result
    })
    // the version in review there, or the one it has, is this one when the release was started again. It can also be the one before
    if (['InProgressSubmission', 'NoModulesUpdated'].includes(result.errorCode)) now = result.message
    else if (result.status !== 'Succeeded') throw new Error(`Edge says ${result.errorCode}: ${result.message} ${JSON.stringify(result.errors)}`)
  }

  return {
    look: async () => now,
    prepare: () => step('/draft/package', { method: 'POST', headers: { 'content-type': 'application/zip' }, body: readFileSync(chrome) }),
    send: async () => {
      if (!now) await step('', json({ notes }))
      now ??= `${version} waits for review`
    },
  }
}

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
    support_url: text('https://github.com/banou26/vault/issues'),
  }
  let there
  let upload

  return {
    look: async () => {
      const answer = await reach(place, {}, by())
      if (answer.status === 404) return
      if (!answer.ok) throw new Error(`addons.mozilla.org says ${answer.status}: ${await answer.text()}`)
      there = await answer.json()
      return there.source ? `${version} is ${there.file.status}` : undefined
    },
    prepare: async () => {
      if (there) return
      upload = (await read(`${api}/upload/`, form({ upload: file(firefox), channel: 'listed' }), by())).uuid
      const { valid, validation } = await until("Mozilla's check", async () => {
        const result = await read(`${api}/upload/${upload}/`, {}, by())
        return result.processed && result
      })
      if (!valid) throw new Error(`Mozilla does not take the package: ${JSON.stringify(validation.messages)}`)
    },
    send: async () => {
      // makes the add-on too, when it is the first version
      if (!there) await ask(addon, json({ ...listing, version: { upload, license: 'MIT', approval_notes: notes } }, 'PUT'), by())
      // the call that makes a version takes no file with it
      await ask(place, form({ source: file(source) }, 'PATCH'), by())
    },
  }
}
