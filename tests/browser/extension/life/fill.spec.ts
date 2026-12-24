import { expect, test } from '@playwright/test'

import { inBoth, PASSWORD, VALUES } from './rig'

const form = '<form action="/in" method="post"><input name="email"><input type="password"><button>Sign in</button></form>'

inBoth((rig) => {
  test.beforeEach(async () => {
    await rig().ask('create', PASSWORD)
  })

  test('the login that was pressed, and one of another address gets this address too', async () => {
    const { ask, popup, visit, originOf } = rig()
    const [here, near, far] = ['shop.example', 'login.shop.example', 'bank.example'].map((host) => `site ${originOf(host)}`) as [string, string, string]
    await ask('set', '1', { name: 'Here', username: 'ada', password: 'first', [here]: true })
    await ask('set', '2', { name: 'Near', username: 'eve', password: 'second', [near]: true })
    await ask('set', '3', { name: 'Far', username: 'joe', password: 'third', [far]: true })
    const page = await visit(form)
    await popup.open()
    await expect.poll(popup.text).toContain('Other addresses')
    await popup.press('Near')
    await expect.poll(page.values).toEqual(['eve', 'second'])
    await expect.poll(popup.isOpen).toBe(false)
    const sites = (await ask('list')).value.map(({ fields }: { fields: object }) => Object.keys(fields).filter((name) => name.startsWith('site ')))
    expect(sites).toEqual([[here], [near, here], [far]])

    // the login of another website opens instead
    await page.go(page.address(form))
    await popup.open()
    await expect.poll(popup.text).toContain('Far')
    await popup.press('Far')
    await expect.poll(popup.text).toContain('joe')
    expect([await page.values(), await popup.isOpen()]).toEqual([['', ''], true])
  })

  test('on http only what was saved on that same address', async () => {
    const { ask, popup, visit, originOf } = rig()
    await ask('set', 'one', { name: 'Safe', username: 'ada', password: 'first', [`site ${originOf('shop.example')}`]: true })
    await ask('set', 'two', { name: 'Open', username: 'eve', password: 'second', [`site ${originOf('shop.example', 'http')}`]: true })
    const page = await visit(form, { scheme: 'http' })
    for (const [name, username, values] of [['Safe', 'ada', ['', '']], ['Open', 'eve', ['eve', 'second']]] as const) {
      await popup.open()
      await expect.poll(popup.text).toContain(username)
      await popup.press(name)
      await expect.poll(page.values, name).toEqual(values)
      await popup.close()
      await expect.poll(popup.isOpen).toBe(false)
    }
  })

  test('after an edit the old password and the new one, where a page asks for both, and for a new login only the new one', async () => {
    const { ask, popup, visit, originOf } = rig()
    await ask('set', 'one', { name: 'Shop', username: 'ada', password: 'first', [`site ${originOf('shop.example')}`]: true })
    const change = `<form>${'<input type="password">'.repeat(3)}<button>Change</button></form>`
    const page = await visit(change)
    const save = async (button: string, password: string) => {
      await popup.press(button)
      await expect.poll(popup.text).toContain('Save and fill')
      await popup.type('Password', password)
      await popup.press('Save and fill')
      await expect.poll(popup.isOpen).toBe(false)
    }
    await popup.open()
    await expect.poll(popup.text).toContain('ada')
    await popup.press('Show Shop')
    await expect.poll(popup.text).toContain('Edit')
    await save('Edit', 'second')
    expect(await page.values()).toEqual(['first', 'second', 'second'])

    await page.go(page.address(change))
    await popup.open()
    await expect.poll(popup.text).toContain('ada')
    await save('New login', 'third')
    expect(await page.values()).toEqual(['', 'third', 'third'])
  })

  test('the page itself before a frame, and no frame of another website', async () => {
    const { ask, popup, visit, originOf, documents } = rig()
    const hosts = ['shop.example', 'login.shop.example', 'bank.example'] as const
    await ask('set', 'one', { name: 'All', username: 'ada', password: 'secret', ...Object.fromEntries(hosts.map((host) => [`site ${originOf(host)}`, true])) })
    const frames = hosts.map((host) => `<iframe src="${originOf(host)}/frame?${encodeURIComponent(form)}"></iframe>`)
    const valuesIn = async (host: string) => (await documents()).find(({ url }) => url.startsWith(`${originOf(host)}/frame`))!.evaluate(VALUES)

    const page = await visit(form + frames[1] + frames[2])
    await popup.open()
    await expect.poll(popup.text).toContain('ada')
    await popup.send()
    await expect.poll(page.values).toEqual(['ada', 'secret'])
    expect([await valuesIn(hosts[1]), await valuesIn(hosts[2])]).toEqual([['', ''], ['', '']])

    await page.go(page.address(`<h1>Shop</h1>${frames[2]}${frames[1]}`))
    await popup.open()
    await expect.poll(popup.text).toContain('ada')
    await popup.send()
    await expect.poll(() => valuesIn(hosts[1])).toEqual(['ada', 'secret'])
    expect(await valuesIn(hosts[2])).toEqual(['', ''])

    await page.go(page.address(`<h1>Shop</h1>${frames[2]}`))
    await popup.open()
    await expect.poll(popup.text).toContain('ada')
    await popup.press('All')
    await expect.poll(popup.text).toContain('Password')
    expect(await valuesIn(hosts[2])).toEqual(['', ''])
  })

  test('beside an advert that is busy with itself', async () => {
    const { ask, popup, visit, originOf, inWindow } = rig()
    await ask('set', 'one', { name: 'Shop', username: 'ada', password: 'secret', [`site ${originOf('shop.example')}`]: true })
    // the driver puts all websites into one process, where a person's Firefox gives each its own
    await inWindow?.(`Services.prefs.setIntPref('fission.webContentIsolationStrategy', 1)`)
    const advert = `<script>
      setTimeout(() => {
        parent.postMessage('busy', '*')
        setTimeout(() => { for (const end = Date.now() + 15_000; Date.now() < end;); })
      }, 1000)
    </script>`
    const page = await visit(`${form}<script>onmessage = ({ data }) => { document.title = data }</script><iframe src="${originOf('bank.example')}/frame?${encodeURIComponent(advert)}"></iframe>`)
    await expect.poll(() => page.evaluate('document.title')).toBe('busy')
    await popup.open()
    await expect.poll(popup.text).toContain('ada')
    await popup.send()
    await expect.poll(page.values, { timeout: 5000 }).toEqual(['ada', 'secret'])
  })

  test('in a small window, which has no button, the popup is a window as well, also with an offer', async () => {
    const { ask, inside, popup, visit, originOf } = rig()
    await ask('set', 'one', { name: 'Shop', username: 'ada', password: 'secret', [`site ${originOf('shop.example')}`]: true })
    const page = await visit(form, { window: { type: 'popup' } })
    const windows = () => inside('chrome.windows.getAll().then(({ length }) => length)')
    const before = await windows()
    await page.press('input')
    await page.pressIcon()
    const small = await popup.findWindow()
    await expect.poll(small.text).toContain('ada')
    await small.press('Shop')
    await expect.poll(page.values).toEqual(['ada', 'secret'])
    await expect.poll(windows).toBe(before)

    await page.fill({ '[type=password]': 'er' })
    await page.press('button')
    const offer = await popup.findWindow()
    await expect.poll(offer.text).toContain('Update the password?')
    await offer.press('Update')
    await expect.poll(windows).toBe(before)
    expect((await ask('list')).value).toMatchObject([{ fields: { password: 'secreter' } }])
  })

  test('nothing once that page is gone', async () => {
    const { ask, popup, visit, originOf } = rig()
    await ask('set', 'one', { name: 'Shop', username: 'ada', password: 'secret', [`site ${originOf('shop.example')}`]: true })
    const page = await visit(form)
    await popup.open()
    await expect.poll(popup.text).toContain('ada')
    await page.go(page.address(form))
    await popup.press('Shop')
    await expect.poll(popup.text).toContain('Not filled')
    expect(await page.values()).toEqual(['', ''])
  })

  test('the code of this moment', async () => {
    const { ask, popup, visit, originOf } = rig()
    await ask('set', 'one', { name: 'Shop', username: 'ada', code: 'JBSWY3DPEHPK3PXP', [`site ${originOf('shop.example')}`]: true })
    const page = await visit('<input autocomplete="one-time-code">')
    await popup.open()
    await expect.poll(popup.text).toContain('ada')
    await popup.send()
    await expect.poll(page.values).toEqual([expect.stringMatching(/^\d{6}$/)])
  })
})
