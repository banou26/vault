import '../weak'

import { expect, test } from 'vitest'

import { startVault, Unreached } from '../../src/vault/vault'
import { account, computer } from '../fakes'

const begin = async () => {
  const [mine, { store, alone }] = [account(), computer()]
  const asked = { looks: 0, open: 0, most: 0, reached: true, closing: Promise.resolve() }
  const vault = startVault(store, alone, async (work) => {
    if (!asked.reached) throw new Unreached('signed out')
    asked.open += 1
    asked.most = Math.max(asked.most, asked.open)
    const look = async () => ((asked.looks += 1), mine.fkn.look())
    const result = await work({ ...mine.fkn, look, name: async () => 'Ben' })
    await asked.closing
    asked.open -= 1
    return result
  })
  await vault.create('correct horse battery staple')
  return { mine, asked, vault }
}

test('nothing goes to FKN before the first sync, and every change after it goes by itself', async () => {
  const { mine, asked, vault } = await begin()
  await vault.set('bank', { password: 'first' })
  expect(asked.looks).toBe(0)
  expect(await vault.sync()).toEqual({ state: 'empty', version: null, account: 'Ben' })
  expect(mine.writes).toBe(0)
  expect((await vault.replace(null)).state).toBe('done')
  await vault.set('bank', { password: 'second' })
  await expect.poll(async () => (await vault.status()).unsent).toBe(false)
  expect(mine.writes).toBe(2)
})

test('one sync at a time, and whoever asks in the middle gets one that saw their change', async () => {
  const { mine, asked, vault } = await begin()
  await vault.replace(null)
  const closing = Promise.withResolvers<void>()
  Object.assign(asked, { looks: 0, closing: closing.promise })
  const first = vault.sync()
  expect(vault.sync(), 'nothing was changed since it began').toBe(first)
  await expect.poll(() => asked.looks).toBe(1)
  await vault.set('late', { password: 'late' })
  const [second, third] = [vault.sync(), vault.sync()]
  closing.resolve()
  expect((await Promise.all([first, second, third])).map(({ state }) => state)).toEqual(['done', 'done', 'done'])
  expect([(await vault.status()).unsent, mine.writes, asked.most, asked.looks]).toEqual([false, 2, 1, 2])
})

test('it says why FKN could not be asked, and goes on later', async () => {
  const { asked, vault } = await begin()
  await vault.replace(null)
  asked.reached = false
  await vault.set('bank', { password: 'first' })
  expect(await vault.sync()).toEqual({ state: 'signed out', version: null })
  expect(await vault.status()).toMatchObject({ unsent: true, last: { state: 'signed out' } })
  asked.reached = true
  expect((await vault.sync()).state).toBe('done')
  expect((await vault.status()).unsent).toBe(false)
})
