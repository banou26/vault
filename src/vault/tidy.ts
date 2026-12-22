import type { Fields } from './items'
import { type Line, type Login, toFields } from './login'

/** Only what says something. */
export const filled = (fields: object): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value && (typeof value !== 'object' || Object.keys(value).length)))

/** The line for what stands among the addresses and is none, or is one where the login must never be filled. */
export const WEBSITE = 'Website'

/**
 * Without `www.`, and nothing when it is no address. Stricter than `URL.canParse`, where browsers differ: the ids of a list come from its addresses and
 * have to be the same in all of them.
 */
export const hostOf = (address: string) =>
  URL.canParse(address) ? /^[a-z][\w+.-]*:\/\/(?:[^/?#\\]*@)?(?:www\.)?([\w.:[\]\-\u0080-\uffff]+)(?:[/?#]|$)/i.exec(address)?.[1] : undefined

/** `never` are the addresses where the login must never be filled. */
type Found = { [name in Exclude<keyof Login, 'lines'>]?: Login[name] | null } & { never?: string[], lines: Omit<Line, 'id'>[] }

/** The fields of what another program wrote, where anything can be missing, `null` or empty. `new URL` takes each address. */
export const tidy = ({ name, sites, never = [], lines, ...others }: Found): Fields => {
  const texts = (sites ?? []).map((site) => site.trim()).filter(Boolean)
  const addresses = texts.map((text) => (/^[^/]*:\/\//.test(text) ? text : `https://${text}`))
  const good = addresses.filter(hostOf)
  const bad = texts.filter((_, at) => !hostOf(addresses[at]!))
  const all = [...lines, ...[...bad, ...never].map((value) => ({ name: WEBSITE, value, hidden: false }))]
  return toFields({
    ...filled({ name: name?.trim() || hostOf(good[0] ?? '') || others.username, ...others }),
    sites: good,
    // known by their names, so that a line that comes in later changes no other, and before those that a person adds
    lines: all.map((line, at) => ({ id: `0${all.slice(0, at).filter(({ name }) => name === line.name).length} ${line.name}`, ...line })),
  })
}
