import type { Fields } from './items'
import { type Line, type Login, toFields } from './login'

/** Only what says something. */
export const filled = (fields: object): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value && (typeof value !== 'object' || Object.keys(value).length)))

/** The line for what stands in the place of an address and is none. */
export const WEBSITE = 'Website'

/**
 * Without `www.`, and nothing when it is no address. Stricter than `URL.canParse`, where browsers differ: the ids of a list come from its addresses and
 * have to be the same in all of them.
 */
export const hostOf = (address: string) =>
  URL.canParse(address) ? /^[a-z][\w+.-]*:\/\/(?:[^/?#\\]*@)?(?:www\.)?([\w.:[\]\-\u0080-\uffff]+)(?:[/?#]|$)/i.exec(address)?.[1] : undefined

/** The same at every import, and before those of the lines that a person adds. */
export const lineId = (at: number) => String(at).padStart(3, '0')

type Found = { [name in Exclude<keyof Login, 'lines'>]?: Login[name] | null } & { lines: Omit<Line, 'id'>[] }

/** The fields of what another program wrote, where anything can be missing, `null` or empty. `new URL` takes each address. */
export const tidy = ({ name, sites, lines, ...others }: Found): Fields => {
  const texts = (sites ?? []).map((site) => site.trim()).filter(Boolean)
  const addresses = texts.map((text) => (text.includes('://') ? text : `https://${text}`))
  const good = addresses.filter(hostOf)
  const bad = texts.filter((_, at) => !hostOf(addresses[at]!))
  return toFields({
    ...filled({ name: name?.trim() || hostOf(good[0] ?? '') || others.username, ...others }),
    sites: good,
    lines: [...lines, ...bad.map((value) => ({ name: WEBSITE, value, hidden: false }))].map((line, at) => ({ id: lineId(at), ...line })),
  })
}
