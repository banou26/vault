import { expect, test, vi } from 'vitest'

import { answer, type Call, far } from '../../src/extension/bridge'
import { Refused } from '../../src/vault/file'
import { Unreached } from '../../src/vault/vault'

const functions = {
  add: (one: number, two: number) => one + two,
  twice: async (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array([...bytes, ...bytes]),
  refuse: () => { throw new Refused('password', 5) },
  miss: async () => { throw new Unreached('silent') },
  fail: async () => { throw new TypeError('no space left') },
}

test('a function far away answers and refuses like one that is near', async () => {
  // a browser copies what goes over, and an error loses its class on the way
  const sendMessage = async (message: Call) => {
    const { call, given } = structuredClone(message)
    return structuredClone(await answer(() => (functions[call as keyof typeof functions] as (...given: unknown[]) => unknown)(...given)))
  }
  vi.stubGlobal('chrome', { runtime: { sendMessage } })
  const { add, twice, refuse, miss, fail } = far<typeof functions>()
  expect(await add(1, 2)).toBe(3)
  expect(await twice(new Uint8Array([1, 2]))).toEqual(new Uint8Array([1, 2, 1, 2]))
  const [refused, missed, failed] = await Promise.all([refuse(), miss(), fail()].map((asked) => asked.catch((error: unknown) => error)))
  expect(refused).toBeInstanceOf(Refused)
  expect(refused).toMatchObject({ why: 'password', since: 5 })
  expect(missed).toBeInstanceOf(Unreached)
  expect(missed).toMatchObject({ why: 'silent' })
  expect(failed).toMatchObject({ message: 'TypeError: no space left' })
})
