import { random, toHex } from './file'
import { equal, type Fields } from './items'

export type Line = { id: string, name: string, value: string, hidden: boolean }

/** The fields of an item as docs/format.md has them, with everything that a login can have several of as a list. */
export type Login = {
  name?: string
  username?: string
  password?: string
  code?: string
  notes?: string
  folder?: string
  favourite?: boolean
  sites: string[]
  lines: Line[]
}

export const several = <T>(fields: Fields, kind: string) =>
  Object.entries(fields).flatMap(([name, value]) => (name.startsWith(`${kind} `) ? [[name.slice(kind.length + 1), value as T] as const] : []))

export const toLogin = (fields: Fields): Login => ({
  ...Object.fromEntries(Object.entries(fields).filter(([name]) => !/^(site|line) /.test(name))),
  sites: several<true>(fields, 'site').map(([address]) => address),
  lines: several<Omit<Line, 'id'>>(fields, 'line').map(([id, line]) => ({ id, ...line })),
})

export const toFields = ({ sites, lines, ...others }: Login): Fields => ({
  ...others,
  ...Object.fromEntries(sites.map((address) => [`site ${address}`, true])),
  ...Object.fromEntries(lines.map(({ id, ...line }) => [`line ${id}`, line])),
})

export const newId = () => toHex(random(8))

/** Anything else is a note. */
export const isLogin = (fields: Fields) => Object.entries(fields).some(([name, value]) => value && /^(username|password|code)$|^(site|passkey) /.test(name))

/** Lines stand in the order of their ids, so that a new one goes to the end. */
export const newLineId = () => `${Date.now().toString(36)}${toHex(random(2))}`

/** What an edit changed, and nothing else: what came in from another device while the form was open stays. */
export const changes = (before: Login, after: Login): Fields => {
  const [was, is] = [toFields(before), toFields(after)]
  return Object.fromEntries(Object.keys({ ...was, ...is }).filter((name) => !equal(was[name], is[name])).map((name) => [name, is[name] ?? null]))
}
