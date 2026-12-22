/** When a value was written, and by which writer. The number never goes back, whatever a device's clock does. */
export type Stamp = [at: number, by: string]
export type Write = [value: unknown, stamp: Stamp]
type Marks = Record<string, Stamp>

/** A field's newest value comes first. `gone` hides what its marks cover, `erased` drops it. */
export type Item = { fields: Record<string, Write[]>, gone?: Marks, erased?: Marks }
export type Items = Record<string, Item>
export type Fields = Record<string, unknown>

const KEEP = 10

export const compare = (a: Stamp, b: Stamp) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)
export const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const covers = (mark: Stamp | undefined, stamp: Stamp) => !!mark && compare(stamp, mark) <= 0

/** Both records under the names of either, always in the same order, so that equal vaults are equal text. */
const both = <A, B>(a: Record<string, A> = {}, b: Record<string, A> = {}, work: (a: A | undefined, b: A | undefined, name: string) => B) =>
  Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].sort().map((name) => [name, work(a[name], b[name], name)]))

const latest = (a?: Marks, b?: Marks): Marks => both(a, b, (one, other) => (!other || (one && covers(one, other)) ? one! : other))

const mergeItem = (a?: Item, b?: Item): Item => {
  const [gone, erased] = [latest(a?.gone, b?.gone), latest(a?.erased, b?.erased)]
  const fields = both(a?.fields, b?.fields, (ours = [], theirs = [], name) =>
    [...ours, ...theirs]
      .filter(([, stamp]) => !covers(erased[name], stamp))
      .sort(([, one], [, other]) => compare(other, one))
      .filter(([, stamp], at, writes) => !at || compare(stamp, writes[at - 1]![1]))
      .slice(0, KEEP),
  )
  return {
    fields: Object.fromEntries(Object.entries(fields).filter(([, writes]) => writes.length)),
    ...(Object.keys(gone).length && { gone }),
    ...(Object.keys(erased).length && { erased }),
  }
}

export const merge = (a: Items, b: Items): Items => both(a, b, mergeItem)

/** What an item shows. A field that was taken away holds `null`. */
export const shown = ({ fields }: Item): Fields =>
  Object.fromEntries(Object.entries(fields).flatMap(([name, [newest]]) => (newest![0] === null ? [] : [[name, newest![0]]])))

/** Deleted, and nothing newer turned up since. */
export const isGone = ({ fields, gone }: Item) => Object.entries(fields).every(([name, [newest]]) => covers(gone?.[name], newest![1]))

const marks = (item?: Item): Marks => Object.fromEntries(Object.entries(item?.fields ?? {}).map(([name, [newest]]) => [name, newest![1]]))

/** Above everything in the vault, and never behind the device's clock. */
const next = (items: Items) =>
  Object.values(items)
    .flatMap((item) => [marks(item), item.gone ?? {}, item.erased ?? {}].flatMap((all) => Object.values(all)))
    .reduce((highest, [at]) => Math.max(highest, at + 1), Date.now())

/** Writes what differs, all of it with one stamp. `null` takes a field away. */
export const set = (items: Items, many: Record<string, Fields>, by: string): Items => {
  const stamp: Stamp = [next(items), by]
  const written = Object.entries(many).map(([id, fields]): [string, Item] => {
    const item = items[id] ?? { fields: {} }
    const [now, gone] = [shown(item), isGone(item)]
    const changed = Object.entries(fields).filter(([name, value]) => gone || !equal(now[name] ?? null, value))
    return [id, { fields: Object.fromEntries(changed.map(([name, value]) => [name, [[value, stamp]]])) }]
  })
  return merge(items, Object.fromEntries(written))
}

export const remove = (items: Items, id: string) => merge(items, { [id]: { fields: {}, gone: marks(items[id]) } })
export const restore = (items: Items, id: string, by: string) => set(items, { [id]: shown(items[id]!) }, by)
/** For good, on every device that takes this in. */
export const erase = (items: Items, id: string) => merge(items, { [id]: { fields: {}, erased: marks(items[id]) } })
