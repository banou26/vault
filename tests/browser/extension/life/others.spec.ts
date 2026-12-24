import { expect, test } from '@playwright/test'

import { inBoth, PASSWORD } from './rig'

inBoth((rig) => {
  test('a web page and a script in it get nothing of the vault, whatever they ask', async () => {
    const { ask, inside, visit, documents, originOf } = rig()
    await ask('create', PASSWORD)
    await ask('set', 'one', { username: 'ada', password: 'secret', [`site ${originOf('shop.example')}`]: true })
    const page = await visit('<h1>Shop</h1>')

    // what the extension has in every web page, if somebody else took it over
    const inPage = (func: string) =>
      inside(`chrome.scripting.executeScript({ target: { tabId: ${page.id} }, func: ${func} }).then(([{ result }]) => result)`)
    const calls: [string, ...unknown[]][] = [
      ['list'], ['status'], ['export'], ['earlier', 'one'], ['offer', page.id], ['unlock', PASSWORD], ['create', PASSWORD], ['remove', 'one'], ['key'], ['use'], ['sync'], ['lock'],
    ]
    for (const [call, ...given] of calls) {
      const message = JSON.stringify({ call, given })
      expect(await inPage(`async () => String(await chrome.runtime.sendMessage(${message}))`), call).toBe('undefined')
    }
    expect((await ask('list')).value).toMatchObject([{ fields: { password: 'secret' } }])
    expect(Object.keys(await inside('chrome.storage.session.get()'))).toContain('key')
    expect(await inPage('async () => { try { return Object.keys(await chrome.storage.session.get()) } catch { return [] } }')).toEqual([])

    const popup = await inside(`new URL('popup.html', location.href).href`)
    expect(await page.evaluate('typeof globalThis.chrome?.runtime?.sendMessage')).toBe('undefined')
    expect(await page.evaluate(`fetch(${JSON.stringify(popup)}).then(() => 'read', () => 'refused')`)).toBe('refused')
    await page.evaluate(`new Promise((done) => {
      const frame = document.createElement('iframe')
      frame.src = ${JSON.stringify(popup)}
      frame.onload = frame.onerror = () => done('done')
      setTimeout(done, 3000, 'done')
      document.body.append(frame)
    })`)
    expect((await documents()).filter(({ url }) => url.startsWith(popup))).toEqual([])
  })
})
