import { expect, test } from '@playwright/test'

import { inBoth, type Rig } from './rig'

const form = '<form action="/in" method="post"><input name="email"><input type="password"><button>Sign in</button></form>'
const ada = { username: 'ada', password: 'secret' }

/** Types into one field after the other. */
const type = async (page: Rig, texts: Record<string, string>, host?: string) => {
  for (const [selector, text] of Object.entries(texts)) {
    await page.press(selector, host)
    await page.type(text)
  }
}
const typeAda = (page: Rig, host?: string) => type(page, { '[name=email]': 'ada', '[type=password]': 'secret' }, host)

/** All that was said, also by the page that is left for it. */
const said = async (page: Rig, count = 1) => {
  await expect.poll(async () => (await page.heard()).length).toBeGreaterThanOrEqual(count)
  await page.open('')
  return (await page.heard()).map(({ typed }: { typed: object }) => typed)
}

inBoth((rig) => {
  test.beforeEach(async () => {
    await rig().open('')
    await rig().inside('chrome.storage.session.clear()')
  })

  const ways: Record<string, [html: string, send?: (page: Rig) => Promise<unknown>]> = {
    'by its button': [form, (page) => page.press('button')],
    'by Enter': ['<input name="email"><input type="password" onkeydown="if (event.key === \'Enter\') document.body.replaceChildren()">', (page) => page.key('Enter')],
    'by the page itself': [form.replace('<form', '<form onsubmit="event.preventDefault(); this.remove()"').replace('type="password"', 'type="password" oninput="if (value === \'secret\') form.requestSubmit()"')],
    'by a button that takes the form away': [form.replace('<button', '<button type="button" onclick="form.remove()"'), (page) => page.press('button')],
    'by what only looks like a button': ['<input name="email"><input type="password"><div onclick="document.body.replaceChildren()">Sign in</div>', (page) => page.press('div')],
    'by going away': [form, (page) => page.open('')],
    'in a shadow root': [`<div><template shadowrootmode="open">${form}</template></div>`, (page) => page.press('button')],
    'beside decoys': [form.replace('<form', '<form><div hidden><input name="user"><input type="password" class="no"></div'), (page) => page.key('Enter')],
    'after something else': [form.replace('<button', '<textarea></textarea><button'), async (page) => { await page.key('Tab'); await page.type('hello'); await page.press('button') }],
    'in a page that lets nobody listen': [`${form}<script>for (const name of ['input', 'click', 'submit']) addEventListener(name, (event) => event.stopImmediatePropagation(), true)</script>`, (page) => page.press('button')],
  }
  for (const [way, [html, send]] of Object.entries(ways)) {
    test(`a sign-in, once, ${way}`, async () => {
      const page = rig()
      await page.open(html)
      await type(page, { '[name=email]': 'ada', '[type=password]:not(.no)': 'secret' })
      await send?.(page)
      expect(await said(page)).toEqual([ada])
    })
  }

  test('a sign-in, though the background was asleep and the page is gone', async () => {
    const page = rig()
    await page.sleep()
    expect(await page.inside('(await chrome.runtime.getContexts({ contextTypes: ["BACKGROUND"] })).length')).toBe(0)
    await page.open(form)
    await typeAda(page)
    await page.open('')
    expect(await said(page)).toEqual([ada])
  })

  test('each attempt with something new in it', async () => {
    const page = rig()
    await page.open(`${form}<script>addEventListener('submit', (event) => event.preventDefault())</script>`)
    await typeAda(page)
    await page.key('Enter')
    await page.press('button')
    await page.evaluate('all("[type=password]")[0].select()')
    await page.type('other')
    await page.press('button')
    expect(await said(page, 2)).toEqual([ada, { ...ada, password: 'other' }])
  })

  test('a sign-in over two pages, with the username of the first', async () => {
    const page = rig()
    const second = '<form action="/in" method="post"><input type="password"><button>Sign in</button></form>'
    await page.open(`<form action="${page.address(second)}" method="post"><input autocomplete="username" name="email"><button>Next</button></form>`)
    await type(page, { '[name=email]': 'ada' })
    await page.press('button')
    await expect.poll(() => page.evaluate('all("[type=password]").length').catch(() => 0)).toBe(1)
    await type(page, { '[type=password]': 'secret' })
    await page.press('button')
    expect(await said(page, 2)).toEqual([{ username: 'ada' }, { password: 'secret' }])
    const kept = await page.inside('Object.values(await chrome.storage.session.get()).filter(({ site }) => site)')
    expect(kept).toEqual([{ site: new URL(page.address('')).origin, ...ada }])
  })

  test('a new account, and a new password', async () => {
    const page = rig()
    await page.open('<form><input name="firstName"><input name="email"><input type="password" id="a"><input type="password" id="b"><button>Sign up</button></form>')
    await type(page, { '[name=firstName]': 'Ada', '[name=email]': 'ada', '#a': 'secret', '#b': 'secret' })
    await page.press('button')
    expect(await said(page)).toEqual([{ username: 'ada', newPassword: 'secret' }])
    await page.inside('chrome.storage.session.clear()')
    await page.open('<form><input type="password" id="a"><input type="password" id="b"><input type="password" id="c"><button>Change</button></form>')
    await type(page, { '#a': 'old', '#b': 'new', '#c': 'new' })
    await page.press('button')
    expect(await said(page)).toEqual([{ password: 'old', newPassword: 'new' }])
  })

  test('what our own filling put there', async () => {
    const page = rig()
    await page.open(form)
    const [seen] = await page.look()
    await page.fill(seen!, seen!.origin, ada)
    await page.press('button')
    expect(await said(page)).toEqual([ada])
  })

  test('the site of a frame, not the one around it', async () => {
    const page = rig()
    for (const host of ['login.shop.example', 'bank.example']) {
      await page.open(`<p>Shop</p><iframe src="${page.address(form, { host })}"></iframe>`)
      await expect.poll(() => page.evaluate('all("input").length', host).catch(() => 0)).toBe(2)
      await typeAda(page, host)
      await page.key('Enter')
      await expect.poll(() => page.heard()).toEqual([{ origin: new URL(page.address('', { host })).origin, typed: ada }])
      await page.inside('chrome.storage.session.clear()')
    }
  })

  test('no password that the page put there itself', async () => {
    const page = rig()
    await page.open('<form onsubmit="return false"><input name="network"><input type="password" value="secret"><button>Save</button></form><script>all("[type=password]")[0].dispatchEvent(new Event("input", { bubbles: true }))</script>')
    await page.press('button')
    await type(page, { input: 'home' })
    await page.press('button')
    expect(await said(page)).toEqual([{ username: 'home' }])
  })

  test('nothing of what is typed anywhere else', async () => {
    const page = rig()
    for (const html of ['<input name="q">', '<input type="email" name="address"><button>Subscribe</button>', '<input name="otp">', '<input name="cardnumber"><input type="password" name="cvv">']) {
      await page.open(`<form onsubmit="return false">${html}</form>`)
      await type(page, Object.fromEntries((await page.evaluate('all("input").map(({ name }) => name)')).map((name: string) => [`[name="${name}"]`, '492118'])))
      await page.key('Enter')
    }
    await page.open(form)
    await typeAda(page)
    await page.press('button')
    expect(await said(page)).toEqual([ada])
  })
})
