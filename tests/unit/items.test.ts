import { expect, test } from 'vitest'

import { type Items, merge, type Write } from '../../src/vault/items'

const upTo = (end: number) => Math.floor(Math.random() * end)
const some = <T>(names: string[], make: () => T) => Object.fromEntries(names.filter(() => upTo(2)).map((name) => [name, make()]))

/** A few names and stamps only, so that any two overlap. A stamp always comes with the same value, as in life, or that was erased. */
const write = (): Write => {
  const [at, by] = [upTo(30), upTo(2) ? 'a' : 'b']
  return upTo(3) ? [at, by, `${at} ${by}`] : [at, by]
}
const vault = (): Items => some(['one', 'two'], () => some(['username', 'password'], () => Array.from({ length: 1 + upTo(14) }, write)))

test('copies can meet in any order, and as often as they like', () => {
  const same = (one: Items, other: Items) => expect(JSON.stringify(one)).toBe(JSON.stringify(other))
  for (let round = 0; round < 3000; round += 1) {
    const [a, b, c] = [vault(), vault(), vault()].map((one) => merge(one, {})) as [Items, Items, Items]
    same(merge(a, b), merge(b, a))
    same(merge(merge(a, b), c), merge(a, merge(b, c)))
    same(merge(merge(a, b), b), merge(a, b))
  }
})
