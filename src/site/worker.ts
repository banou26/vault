/// <reference lib="webworker" />
// Keeps the website for when there is no network. The page names all files of its build (vite.config.ts), so nothing is ever put together from two
// builds. A new build is fetched as a whole beside the one that runs, and shows at the next load.
declare const self: ServiceWorkerGlobalScope
export {}

/** The newest build that is all here: its page goes into the cache last. */
const kept = async () => {
  for (const name of (await caches.keys()).reverse()) {
    const page = await caches.match('/', { cacheName: name })
    if (page) return { name, page }
  }
}

const refresh = async () => {
  const page = await fetch('/', { cache: 'no-store' })
  const text = await page.clone().text()
  const files = /name="files" content="([^"]+)"/.exec(text)?.[1]!.split(' ')
  const before = await kept()
  if (!files || text === (await before?.page.text())) return
  const name = new Date().toISOString()
  const cache = await caches.open(name)
  await cache.addAll(files)
  await cache.put('/', page)
  // a tab that is open since before still loads files of its own build
  for (const old of await caches.keys()) if (old !== name && old !== before?.name) await caches.delete(old)
}

self.addEventListener('install', (event) => event.waitUntil(refresh()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (event) => {
  const { request } = event
  const { pathname } = new URL(request.url)
  if (request.mode === 'navigate' && pathname === '/') {
    event.respondWith(kept().catch(() => undefined).then((build) => build?.page ?? fetch(request)))
    event.waitUntil(refresh().catch(() => {}))
  }
  // the name of a file says what is in it, so a `Vary` of the server changes nothing
  if (pathname.startsWith('/assets/')) event.respondWith(caches.match(request, { ignoreVary: true }).then((file) => file ?? fetch(request)))
})
