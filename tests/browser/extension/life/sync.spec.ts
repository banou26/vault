import { test } from '@playwright/test'

import { expect, inBoth, PASSWORD } from './rig'

inBoth((rig) => {
  test('a change goes to FKN by itself, and what had to wait goes when the popup opens and after unlocking', async () => {
    const { ask, inside, popup, sleep } = rig()
    const version = () => inside(`chrome.storage.local.get('fkn').then(({ fkn }) => fkn.version)`)
    const reach = (why?: 'silent') => inside(`chrome.storage.local.get('fkn').then(({ fkn }) => chrome.storage.local.set({ fkn: { ...fkn, why: ${JSON.stringify(why ?? '')} } }))`)
    const waits = async (id: string) => {
      await reach('silent')
      await ask('set', id, { name: id, password: 'secret' })
      await expect.poll(async () => (await ask('status')).value).toMatchObject({ unsent: true, last: { state: 'silent' } })
    }
    await ask('create', PASSWORD)
    expect(await ask('signIn')).toEqual({ value: true })
    expect(await ask('sync')).toMatchObject({ value: { state: 'empty', account: 'Ben' } })
    // the browser stops it while the person reads whose account it is
    await sleep()
    await ask('replace', null, 'Ben')
    await ask('set', 'one', { name: 'one', password: 'secret' })
    await expect.poll(version).toBe(2)

    await waits('two')
    await reach()
    await popup.open()
    await expect.poll(popup.text).toContain('Synced')
    expect(await version()).toBe(3)
    await popup.close()
    await expect.poll(popup.isOpen).toBe(false)

    await waits('three')
    await ask('lock')
    await reach()
    await popup.open()
    await expect.poll(popup.text).toContain('Unlock')
    await popup.type('Main password', PASSWORD)
    await popup.press('Unlock')
    await expect.poll(popup.text).toContain('Synced')
    expect(await version()).toBe(4)
  })
})
