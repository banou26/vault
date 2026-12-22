/**
 * How a login stands to a web page, by the addresses it was saved for. `here`: the same host and port, and on http only what was saved there. `near`:
 * another host of the same owner, never for a page on http.
 */
export const groupOf = (sites: string[], { origin, isNear }: { origin: string, isNear: (address: string) => boolean }): 'here' | 'near' | 'other' => {
  const page = new URL(origin)
  const isHere = (site: string) => {
    const saved = URL.parse(site)
    return saved?.origin === page.origin || (saved?.protocol === 'http:' && page.protocol === 'https:' && saved.host === page.host)
  }
  return sites.some(isHere) ? 'here' : page.protocol === 'https:' && sites.some(isNear) ? 'near' : 'other'
}
