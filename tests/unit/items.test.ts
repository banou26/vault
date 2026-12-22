import { expect, test } from 'vitest'

import { type Items, merge, type Stamp } from '../../src/vault/items'

const upTo = (end: number) => Math.floor(Math.random() * end)
const stamp = (): Stamp => [upTo(30), upTo(2) ? 'a' : 'b']
const some = <T>(names: string[], make: () => T) => Object.fromEntries(names.filter(() => upTo(2)).map((name) => [name, make()]))

/** A few names and stamps only, so that any two overlap. A stamp always comes with the same value, as in life. */
const vault = (): Items =>
  some(['one', 'two'], () => {
    const fields = some(['username', 'password'], () => Array.from({ length: 1 + upTo(14) }, stamp).map((at) => [`${at}`, at] as [string, Stamp]))
    return { fields, gone: some(['username', 'password'], stamp), erased: some(['username', 'password'], stamp) }
  })

test('copies can meet in any order, and as often as they like', () => {
  const same = (one: Items, other: Items) => expect(JSON.stringify(one)).toBe(JSON.stringify(other))
  for (let round = 0; round < 3000; round += 1) {
    const [a, b, c] = [vault(), vault(), vault()].map((one) => merge(one, {})) as [Items, Items, Items]
    same(merge(a, b), merge(b, a))
    same(merge(merge(a, b), c), merge(a, merge(b, c)))
    same(merge(merge(a, b), b), merge(a, b))
  }
})
