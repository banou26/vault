import { expect, test } from '@playwright/test'

import { inBoth, PASSWORD, type Rig } from './rig'

const [username, password, code] = ['<input name="email">', '<input type="password">', '<input name="otp">']
/** A form, and the page that comes after it when it is not the one that says Welcome. */
const formOf = (inputs: string, next?: string) =>
  `<form action="${next ? `/next?${encodeURIComponent(next)}` : '/in'}" method="post">${inputs}<button>Go on</button></form>`
const form = formOf(username + password)
const DOT = '\u00a0'

const wait = (time: number) => new Promise((done) => setTimeout(done, time))
/** What is typed on a page still waits in the memory of the browser. */
const waiting = ({ inside }: Rig): Promise<object[]> =>
  inside(`Object.entries(await chrome.storage.session.get()).filter(([name]) => name.startsWith('typed ')).map(([, typed]) => typed)`)
const passwords = async ({ ask }: Rig) => (await ask('list')).value.map(({ fields }: { fields: { password: string } }) => fields.password)

inBoth((rig) => {
  test.beforeEach(async () => {
    await rig().ask('create', PASSWORD)
  })

  const signIn = async (html = form, texts: Record<string, string> = { '[name=email]': 'ada', '[type=password]': 'secret' }, host = 'shop.example') => {
    const page = await rig().visit(html, { host })
    await page.fill(texts)
    await page.press('button')
    return page
  }

  for (const when of ['before', 'after'] as const) test(`locked ${when} the sign-in there is only a dot, and the offer comes after unlocking`, async () => {
    const { ask, popup } = rig()
    if (when === 'before') await ask('lock')
    const page = await signIn(formOf(username + password, formOf(code)))
    await expect.poll(page.values).toEqual([''])
    await ask('lock')
    await page.press('button')
    await expect.poll(page.text).toContain('Welcome')
    await wait(4000)
    expect([await popup.isOpen(), await page.badge()]).toEqual([false, DOT])
    await popup.open()
    await expect.poll(popup.text).toContain('Unlock')
    await popup.type('Main password', PASSWORD)
    await popup.press('Unlock')
    await expect.poll(popup.text).toContain('Save this login?')
    await popup.press('Save')
    await expect.poll(() => passwords(rig())).toEqual(['secret'])
    await expect.poll(page.badge).toBe('')
    expect(await waiting(rig())).toEqual([])
  })

  test('what the vault has already is not offered, and leaves no dot', async () => {
    const { ask, popup, originOf } = rig()
    await ask('set', 'one', { username: 'Ada', password: 'secret', [`site ${originOf('login.shop.example')}`]: true })
    const page = await signIn()
    await expect.poll(page.text).toContain('Welcome')
    await wait(4000)
    expect([await popup.isOpen(), await page.badge(), await waiting(rig())]).toEqual([false, '', []])
  })

  test('it waits as long as the page asks for a password or a code, and the last attempt counts', async () => {
    const { popup } = rig()
    // each step in the place of the one before, without another page
    const page = await signIn(`${form}<script>
      const form = document.querySelector('form')
      let step = 0
      form.onsubmit = (event) => {
        event.preventDefault()
        if ((step += 1) === 1) form.reset()
        else form.innerHTML = step === 2 ? '${code}<button>Go on</button>' : '<h1>Welcome</h1>'
      }
    </script>`)
    await wait(4000)
    expect([await popup.isOpen(), await page.badge()]).toEqual([false, DOT])
    await popup.open()
    await expect.poll(popup.text, 'whoever opens it now came to fill').toContain('No logins yet')
    await popup.close()
    await expect.poll(popup.isOpen).toBe(false)
    await page.fill({ '[name=email]': 'ada', '[type=password]': 'right' })
    await page.press('button')
    await expect.poll(page.values).toEqual([''])
    await wait(4000)
    expect(await popup.isOpen()).toBe(false)
    await page.press('button')
    await expect.poll(popup.text).toContain('Save this login?')
    await popup.press('Save')
    await expect.poll(() => passwords(rig())).toEqual(['right'])
  })

  test('a password that the website did not take is not offered', async () => {
    const { popup } = rig()
    const page = await signIn(formOf(username + password, form))
    await expect.poll(page.values).toEqual(['', ''])
    await expect.poll(() => waiting(rig())).toEqual([])
    await expect.poll(page.badge).toBe('')
    await page.fill({ '[name=email]': 'ada', '[type=password]': 'right' })
    await page.press('button')
    await expect.poll(popup.text).toContain('Save this login?')
    await popup.press('Save')
    await expect.poll(() => passwords(rig())).toEqual(['right'])
  })

  test('a password that was refused in the same page is not offered on the one for a forgotten password', async () => {
    const { popup } = rig()
    const forgotten = `<form name="forgot-password" action="/in" method="post">${username}<button>Go on</button></form>`
    const page = await signIn(`${form}<a href="/next?${encodeURIComponent(forgotten)}">Forgot it?</a>
      <script>document.querySelector('form').onsubmit = (event) => event.preventDefault()</script>`)
    await page.press('a')
    await expect.poll(page.values).toEqual([''])
    await page.fill({ '[name=email]': 'ada' })
    await page.press('button')
    await expect.poll(page.text).toContain('Welcome')
    await wait(4000)
    expect([await popup.isOpen(), await page.badge()]).toEqual([false, ''])
    expect(await waiting(rig())).toMatchObject([{ alone: 'ada' }])
    expect((await waiting(rig()))[0]).not.toHaveProperty('password')
  })

  test('a page that asks for one more address after the sign-in only holds the offer back', async () => {
    const { popup } = rig()
    const page = await signIn(formOf(username + password, `<form name="account"><input name="phone"><button>Go on</button></form><a href="/in">Not now</a>`))
    await expect.poll(page.values).toEqual([''])
    await wait(4000)
    expect([await popup.isOpen(), await page.badge()]).toEqual([false, DOT])
    await page.press('a')
    await expect.poll(popup.text).toContain('Save this login?')
  })

  test('an offer does not take the place of what somebody does in the popup', async () => {
    const { popup, ask } = rig()
    const page = await signIn(`${form}<script>document.querySelector('form').onsubmit = (event) => event.preventDefault()</script>`)
    await popup.open()
    await expect.poll(popup.text).toContain('No logins yet')
    await popup.press('New login')
    await expect.poll(popup.text).toContain('Save and fill')
    await page.evaluate(`document.querySelector('form').remove()`)
    // every screen hears of a change
    await ask('set', 'one', { name: 'Elsewhere' })
    await wait(1500)
    expect(await popup.text()).not.toContain('Save this login?')
  })

  test('a username and its password on two pages are one login', async () => {
    const { popup, ask } = rig()
    const page = await signIn(formOf(username, formOf(password)), { '[name=email]': 'ada' })
    await expect.poll(page.values).toEqual([''])
    expect([await popup.isOpen(), await page.badge()]).toEqual([false, ''])
    await page.fill({ '[type=password]': 'secret' })
    await page.press('button')
    await expect.poll(popup.text).toContain('Save this login?')
    await popup.press('Save')
    await expect.poll(async () => (await ask('list')).value).toMatchObject([{ fields: { username: 'ada', password: 'secret' } }])
  })

  test('not now is for this time, and never here is for this website', async () => {
    const { popup, own, inside, originOf } = rig()
    for (const [answer, again] of [['Not now', true], ['Never here', false]] as const) {
      const page = await signIn()
      await expect.poll(popup.text).toContain('Save this login?')
      await popup.press(answer)
      await expect.poll(popup.isOpen).toBe(false)
      expect([await waiting(rig()), await passwords(rig())], answer).toEqual([[], []])
      await expect.poll(page.badge).toBe('')
      expect(await inside('(await chrome.storage.local.get({ never: [] })).never')).toEqual(again ? [] : [originOf('shop.example')])
    }
    const page = await signIn()
    await expect.poll(page.text).toContain('Welcome')
    await wait(4000)
    expect([await popup.isOpen(), await waiting(rig())]).toEqual([false, []])
    expect(await own.text()).not.toContain('Save this login?')
  })

  test('none for the vault itself, and none where the person switched them off', async () => {
    const { popup, inside } = rig()
    for (const host of ['vault.fkn.app', 'shop.example']) {
      const page = await signIn(form, undefined, host)
      await expect.poll(page.text).toContain('Welcome')
      await wait(4000)
      expect([await popup.isOpen(), await page.badge(), await waiting(rig())], host).toEqual([false, '', []])
      await inside('chrome.storage.local.set({ offers: false })')
    }
  })

  test('two tabs have one each, and it opens only over its own', async () => {
    const { popup } = rig()
    const both = [await signIn(form, { '[name=email]': 'ada', '[type=password]': 'first' }), await signIn(form, { '[name=email]': 'eve', '[type=password]': 'second' })]
    await expect.poll(popup.text).toContain('eve')
    await expect.poll(both[0]!.badge).toBe(DOT)
    await popup.press('Save')
    await expect.poll(popup.isOpen).toBe(false)
    await both[0]!.show()
    await expect.poll(popup.text).toContain('ada')
    await popup.press('Save')
    await expect.poll(async () => (await passwords(rig())).sort()).toEqual(['first', 'second'])
  })

  test('it waits for a web page, since it can say nothing beside one of the browser', async () => {
    const { popup } = rig()
    const page = await signIn(formOf(username + password, formOf(code)))
    await expect.poll(page.values).toEqual([''])
    await page.go('about:blank')
    await wait(4000)
    expect([await popup.isOpen(), await page.badge()]).toEqual([false, DOT])
    await page.go(page.address('<h1>Shop</h1>'))
    await expect.poll(popup.text).toContain('Save this login?')
  })

  test('it waits for somebody who types, and not for a field that only has the keyboard', async () => {
    const { popup } = rig()
    const page = await signIn(formOf(username + password, '<textarea autofocus></textarea>'))
    await expect.poll(() => page.evaluate('document.activeElement.localName').catch(() => '')).toBe('textarea')
    for (let letters = 1; letters <= 20; letters += 1) {
      await page.type('a')
      expect(await popup.isOpen(), `after ${letters} letters`).toBe(false)
      await wait(200)
    }
    await expect.poll(popup.text).toContain('Save this login?')
  })

  test('nothing is left of it once the tab is closed', async () => {
    const { inside, ask } = rig()
    await ask('lock')
    const page = await signIn()
    await expect.poll(() => waiting(rig())).toMatchObject([{ username: 'ada', password: 'secret' }])
    await inside(`chrome.tabs.remove(${page.id})`)
    await expect.poll(() => waiting(rig())).toEqual([])
  })
})
