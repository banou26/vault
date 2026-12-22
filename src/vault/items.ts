/** Which of two changes is the later one: a number, and the writer when the numbers are the same. */
export type Stamp = [at: number, by: string]
/** `null` says that the field was taken away. An erased value is left out, and only its stamp stays. */
export type Write = [at: number, by: string, value?: unknown]
/** Each field with its last values, the newest first. */
export type Item = Record<string, Write[]>
export type Items = Record<string, Item>
export type Fields = Record<string, unknown>

const KEEP = 10

export const compare = (a: Stamp | Write, b: Stamp | Write) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)
export const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Both records under the names of either, always in the same order, so that equal vaults are equal text. */
const both = <T>(a: Record<string, T> = {}, b: Record<string, T> = {}, work: (a?: T, b?: T) => T): Record<string, T> =>
  Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].sort().map((name) => [name, work(a[name], b[name])]))

/** Of two with the same stamp the erased one stays. */
const mergeField = (ours: Write[] = [], theirs: Write[] = []) =>
  [...ours, ...theirs]
    .sort((one, other) => compare(other, one) || one.length - other.length)
    .filter((write, at, writes) => !at || compare(write, writes[at - 1]!))
    .slice(0, KEEP)

export const merge = (a: Items, b: Items): Items => both(a, b, (ours, theirs) => both(ours, theirs, mergeField))

/** What was not erased, the newest first. */
export const left = (writes: Write[] = []) => writes.filter(({ length }) => length > 2)

/** What an item shows. */
export const shown = (item: Item): Fields =>
  Object.fromEntries(Object.entries(item).flatMap(([name, writes]) => left(writes).slice(0, 1).flatMap(([, , value]) => (value === null ? [] : [[name, value]]))))

/**
 * Writes what differs. `null` takes a field away, and `undefined` says nothing about it. A number is always above those that the field has here. `clock`
 * is in milliseconds for what a person types, and in seconds for what comes from a file. So no file covers what was typed on another device.
 */
export const set = (items: Items, many: Record<string, Fields>, by: string, clock = Date.now()): Items => {
  const written = Object.entries(many).map(([id, fields]): [string, Item] => {
    const item = items[id] ?? {}
    const now = shown(item)
    const changed = Object.entries(fields).filter(([name, value]) => value !== undefined && !equal(now[name] ?? null, value))
    return [id, Object.fromEntries(changed.map(([name, value]): [string, Write[]] => [name, [[Math.max(clock, (item[name]?.[0]?.[0] ?? 0) + 1), by, value]]]))]
  })
  return merge(items, Object.fromEntries(written))
}

/** For good, on every device that takes this in. What was typed elsewhere meanwhile has a stamp of its own, and stays. */
export const erase = (items: Items, id: string): Items =>
  merge(items, { [id]: Object.fromEntries(Object.entries(items[id] ?? {}).map(([name, writes]) => [name, writes.map(([at, by]): Write => [at, by])])) })
