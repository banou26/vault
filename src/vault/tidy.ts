import type { Fields } from './items'
import { type Line, type Login, toFields } from './login'

/** Only what says something. */
export const filled = (fields: object): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value && (typeof value !== 'object' || Object.keys(value).length)))

/** What stands among the addresses and is no site of the login is a line. Its id is this and the text, and no other line begins so. */
export const ADDRESS = '1 '

/**
 * Without `www.`, and nothing when it is no address. Stricter than `URL.canParse`, where browsers differ: the ids of a list come from its addresses and
 * have to be the same in all of them.
 */
export const hostOf = (address: string) =>
  URL.canParse(address) ? /^[a-z][\w+.-]*:\/\/(?:[^/?#\\]*@)?(?:www\.)?([\w.:[\]\-\u0080-\uffff]+)(?:[/?#]|$)/i.exec(address)?.[1] : undefined

/** An address can have another one inside. */
export const addressOf = (text: string) => (/^[^/]*:\/\//.test(text) ? text : `https://${text}`)

/** `onlyShown` are addresses where the login must not be offered. */
type Found = { [name in Exclude<keyof Login, 'lines'>]?: Login[name] | null } & { onlyShown?: string[], lines: Omit<Line, 'id'>[] }

/** The fields of what another program wrote, where anything can be missing, `null` or empty. `new URL` takes each address. */
export const tidy = ({ name, sites, onlyShown = [], lines, ...others }: Found): Fields => {
  const texts = (sites ?? []).map((site) => site.trim()).filter(Boolean)
  const addresses = texts.map(addressOf)
  const good = addresses.filter(hostOf)
  const bad = texts.filter((_, at) => !hostOf(addresses[at]!))
  // by its name, so that a line that comes in later changes no other. All of them stand before those that a person adds
  const idOf = (name: string, at: number) => `0${lines.slice(0, at).filter((line) => line.name === name).length} ${name}`
  return toFields({
    ...filled({ name: name?.trim() || hostOf(good[0] ?? '') || others.username, ...others }),
    sites: good,
    lines: [
      ...lines.map((line, at) => ({ id: idOf(line.name, at), ...line })),
      ...[...bad, ...onlyShown].filter(Boolean).map((value) => ({ id: ADDRESS + value, name: 'Website', value, hidden: false })),
    ],
  })
}
