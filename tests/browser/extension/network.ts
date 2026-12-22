import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { type AddressInfo, connect } from 'node:net'

const site = 'build/site'

/** What `_headers` says about a path, read as Cloudflare Pages reads it. */
const headersOf = (path: string) =>
  readFileSync(`${site}/_headers`, 'utf8')
    .split(/\n(?=\S)/)
    .map((rule) => rule.split('\n'))
    .filter(([pattern]) => (pattern!.endsWith('*') ? path.startsWith(pattern!.slice(0, -1)) : path === pattern))
    .flatMap(([, ...lines]) => lines.filter(Boolean).map((line) => line.trim().split(/: (.*)/).slice(0, 2)))

/**
 * A network for a browser, which uses it as its proxy. vault.fkn.app is the built website, under a certificate made for the test, and everything else
 * is as it is. A name in `silent` takes a connection and never says a word, and one in `gone` refuses it. `asked` is every name so far.
 */
export const openNetwork = async () => {
  const pem = execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=vault.fkn.app', '-keyout', '-', '-out', '-'],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  )
  const pages = createSecureServer({ key: pem, cert: pem }, ({ url }, response) => {
    const { pathname } = new URL(url!, 'https://vault.fkn.app')
    const file = `${site}${pathname}${pathname.endsWith('/') ? 'index.html' : ''}`
    const found = existsSync(file)
    response.writeHead(found ? 200 : 404, [['Content-Type', 'text/html'], ...headersOf(pathname)].flat()).end(found && readFileSync(file))
  })
  const state = { silent: [] as string[], gone: [] as string[], asked: [] as string[] }
  const proxy = createServer((_, response) => response.writeHead(403).end())
  proxy.on('connect', ({ url }, socket) => {
    const [name, port] = url!.split(':')
    state.asked.push(name!)
    socket.on('error', () => {})
    if (state.gone.includes(name!)) return socket.destroy()
    socket.write('HTTP/1.1 200 OK\r\n\r\n')
    if (state.silent.includes(name!)) return
    if (name === 'vault.fkn.app') return pages.emit('connection', socket)
    const there = connect(Number(port), name).on('error', () => socket.destroy())
    socket.on('close', () => there.destroy()).pipe(there).pipe(socket)
  })
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done))
  return Object.assign(state, { port: (proxy.address() as AddressInfo).port, close: () => (proxy.closeAllConnections(), proxy.close()) })
}
