import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { type AddressInfo, connect } from 'node:net'

const TYPES: Record<string, string> = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' }

/** What `_headers` says about a path, read as Cloudflare Pages reads it. */
const headersOf = (site: string, path: string) =>
  readFileSync(`${site}/_headers`, 'utf8')
    .split(/\n(?=\S)/)
    .map((rule) => rule.split('\n'))
    .filter(([pattern]) => (pattern!.endsWith('*') ? path.startsWith(pattern!.slice(0, -1)) : path === pattern))
    .flatMap(([, ...lines]) => lines.filter(Boolean).flatMap((line) => line.trim().split(/: (.*)/).slice(0, 2)))

/** A key and its certificate, which nobody else has signed. */
const certified = () => {
  const asked = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=vault.fkn.app', '-keyout', '-', '-out', '-']
  const pem = execFileSync('openssl', asked, { stdio: ['ignore', 'pipe', 'ignore'] })
  return { key: pem, cert: pem }
}

/**
 * A network for a browser, which reaches everything through it. vault.fkn.app is the built website, and the rest is as it is: a name in `silent` takes a
 * connection and never says a word, and one in `gone` refuses it. With `rig` the website is http://localhost, for the copy of FKN on
 * http://localhost:1234 and built for it, and there is nothing else. `asked` is every other name so far.
 */
export const openNetwork = async ({ rig = false } = {}) => {
  const state = { silent: [] as string[], gone: [] as string[], asked: [] as string[] }
  const site = rig ? 'build/rig-site' : 'build/site'
  const answer = ({ url }: IncomingMessage, response: ServerResponse) => {
    const { host, pathname } = new URL(url!, 'http://localhost')
    if (host !== 'localhost') state.asked.push(host)
    const file = `${site}${pathname}${pathname.endsWith('/') ? 'index.html' : ''}`
    const found = host === 'localhost' && existsSync(file)
    const headers = headersOf(site, pathname).map((part) => (rig ? part.replace('https://fkn.app', 'http://localhost:1234') : part))
    response.writeHead(found ? 200 : 404, ['Content-Type', TYPES[file.split('.').pop()!] ?? 'text/html', ...headers]).end(found && readFileSync(file))
  }
  const pages = rig ? undefined : createSecureServer(certified(), answer)
  const proxy = createServer(answer)
  proxy.on('connect', ({ url }, socket) => {
    const [name, port] = url!.split(':')
    state.asked.push(name!)
    socket.on('error', () => {})
    if (rig || state.gone.includes(name!)) return socket.destroy()
    socket.write('HTTP/1.1 200 OK\r\n\r\n')
    if (state.silent.includes(name!)) return
    if (name === 'vault.fkn.app') return pages!.emit('connection', socket)
    const there = connect(Number(port), name).on('error', () => socket.destroy())
    socket.on('close', () => there.destroy()).pipe(there).pipe(socket)
  })
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done))
  const { port } = proxy.address() as AddressInfo
  const fkn = ['localhost:1234', 'localhost:3000', 'localhost:9000']
  return {
    ...state,
    args: [`--proxy-server=127.0.0.1:${port}`, `--proxy-bypass-list=${['<-loopback>', ...fkn].join(';')}`, '--ignore-certificate-errors'],
    prefs: {
      'network.proxy.type': 1,
      ...Object.fromEntries(['http', 'ssl'].flatMap((kind) => [[`network.proxy.${kind}`, '127.0.0.1'], [`network.proxy.${kind}_port`, port]])),
      'network.proxy.allow_hijacking_localhost': true,
      'network.proxy.no_proxies_on': fkn.join(', '),
    },
    close: () => (proxy.closeAllConnections(), proxy.close()),
  }
}
