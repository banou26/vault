import '../weak'

import { expect, test } from 'vitest'

import { startVault, Unreached } from '../../src/vault/vault'
import { account, computer } from '../fakes'

const begin = async () => {
  const [mine, { store, alone }] = [account(), computer()]
  const asked = { looks: 0, open: 0, most: 0, reached: true, name: 'Ben', closing: Promise.resolve() }
  const start = () => startVault(store, alone, async (work) => {
    if (!asked.reached) throw new Unreached('signed out')
    asked.open += 1
    asked.most = Math.max(asked.most, asked.open)
    const look = async () => ((asked.looks += 1), mine.fkn.look())
    const result = await work({ ...mine.fkn, look, name: async () => asked.name })
    await asked.closing
    asked.open -= 1
    return result
  })
  const vault = start()
  await vault.create('correct horse battery staple')
  const share = async () => {
    await vault.sync()
    await vault.replace(null, 'Ben')
  }
  return { mine, asked, vault, share, start }
}

test('nothing goes to FKN before the first sync, and every change after it goes by itself', async () => {
  const { mine, asked, vault } = await begin()
  await vault.set('bank', { password: 'first' })
  expect(asked.looks).toBe(0)
  expect(await vault.sync()).toEqual({ state: 'empty', version: null, account: 'Ben' })
  expect(mine.writes).toBe(0)
  expect((await vault.replace(null, 'Ben')).state).toBe('done')
  await vault.set('bank', { password: 'second' })
  await expect.poll(async () => (await vault.status()).unsent).toBe(false)
  expect(mine.writes).toBe(2)
})

test('the yes to an empty account counts for that one and no other, also when the browser stopped the background after it asked', async () => {
  const { mine, asked, vault, start } = await begin()
  expect((await vault.sync()).account).toBe('Ben')
  asked.name = 'Ada'
  expect(await vault.replace(null, 'Ben')).toEqual({ state: 'empty', version: null, account: 'Ada' })
  expect(mine.writes).toBe(0)
  expect((await start().replace(null, 'Ada')).state).toBe('done')
})

test('one sync at a time, and whoever asks in the middle gets one that saw their change', async () => {
  const { mine, asked, vault, share } = await begin()
  await share()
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
  const { asked, vault, share } = await begin()
  await share()
  asked.reached = false
  await vault.set('bank', { password: 'first' })
  expect(await vault.sync()).toEqual({ state: 'signed out', version: null })
  expect(await vault.status()).toMatchObject({ unsent: true, last: { state: 'signed out' } })
  asked.reached = true
  expect((await vault.sync()).state).toBe('done')
  expect((await vault.status()).unsent).toBe(false)
})
