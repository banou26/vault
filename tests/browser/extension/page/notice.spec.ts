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

  const fields = '<input name="email"><input type="password">'
  const pressButton = (page: Rig) => page.press('button')
  const ways: Record<string, [html: string, send?: (page: Rig) => Promise<unknown>]> = {
    'by its button': [form, pressButton],
    'by a button that takes the form away': [form.replace('<button', '<button type="button" onclick="form.remove()"'), pressButton],
    'by what only looks like a button': [`${fields}<div onclick="document.body.replaceChildren()">Sign in</div>`, (page) => page.press('div')],
    'by Enter': [`${fields}<script>document.onkeydown = ({ key }) => { if (key === 'Enter') document.body.replaceChildren() }</script>`, (page) => page.key('Enter')],
    'by the page itself': [`<form onsubmit="this.reset(); return false">${fields}</form><script>
      oninput = ({ target }) => { if (target.value === 'secret') target.form.requestSubmit() }
    </script>`],
    'by going away': [form, (page) => page.open('')],
    'in a shadow root': [`<div><template shadowrootmode="open">${form}</template></div>`, pressButton],
    'in a page that lets nobody listen': [`${form}<script>
      for (const name of ['input', 'click', 'submit']) addEventListener(name, (event) => event.stopImmediatePropagation(), true)
    </script>`, pressButton],
    'beside decoys': [`<form action="/in"><div hidden><input name="user"><input type="password" class="no"></div>${fields}<button>Sign in</button></form>`, pressButton],
    'before something else': [`<form action="/in">${fields}<input name="captcha"><button>Sign in</button></form><textarea></textarea>`, async (page) => {
      for (const text of ['x7k', '', 'hello']) {
        await page.key('Tab')
        await page.type(text)
      }
      await pressButton(page)
    }],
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
    await page.evaluate('all("[name=email]")[0].select()')
    await page.type('eve')
    await page.press('button')
    expect(await said(page, 3)).toEqual([ada, { username: 'ada', password: 'other' }, { username: 'eve', password: 'other' }])
  })

  test('nothing a second time when something else is typed later', async () => {
    const page = rig()
    await page.open(`<div>${fields}<p onclick="parentNode.hidden = true">Sign in</p></div><input name="q">`)
    await typeAda(page)
    await page.press('p')
    await type(page, { '[name=q]': 'shoes' })
    await page.key('Enter')
    expect(await said(page)).toEqual([ada])
  })

  test('a password that is shown while it is typed', async () => {
    const page = rig()
    const eye = `<input type="checkbox" onclick="previousElementSibling.type = 'text'">`
    await page.open(`<form action="/in"><input name="email"><input name="clave" type="password" autocomplete="new-password">${eye}<button>Sign in</button></form>`)
    await type(page, { '[name=email]': 'ada', '[name=clave]': 'sec' })
    await page.press('[type=checkbox]')
    await type(page, { '[name=clave]': 'ret' })
    expect(await page.evaluate('all("[name=clave]")[0].type')).toBe('text')
    await page.press('button')
    expect(await said(page, 2)).toEqual([{ ...ada, password: 'sec' }, ada])
  })

  test('a username in a field that was for the password before', async () => {
    const page = rig()
    await page.open('<form onsubmit="return false"><input type="password" name="password"><button>Next</button></form>')
    await page.press('input')
    await page.evaluate('Object.assign(all("input")[0], { type: "text", name: "username" })')
    await type(page, { input: 'ada' })
    await page.press('button')
    expect(await said(page)).toEqual([{ username: 'ada' }])
  })

  test('a sign-in over two pages, one after the other', async () => {
    const page = rig()
    const second = '<form action="/in" method="post"><input type="password"><button>Sign in</button></form>'
    await page.open(`<form action="${page.address(second)}" method="post"><input autocomplete="username" name="email"><button>Next</button></form>`)
    await type(page, { '[name=email]': 'ada' })
    await page.press('button')
    await expect.poll(() => page.evaluate('all("[type=password]").length').catch(() => 0)).toBe(1)
    await type(page, { '[type=password]': 'secret' })
    await page.press('button')
    expect(await said(page, 2)).toEqual([{ username: 'ada' }, { password: 'secret' }])
  })

  test('a new account, and a new password', async () => {
    const page = rig()
    await page.open('<form><input name="firstName"><input name="email"><input type="password" id="a"><input type="password" id="b"><button>Sign up</button></form>')
    await type(page, { '[name=firstName]': 'Ada', '[name=email]': 'ada', '#a': 'secret', '#b': 'secret' })
    await page.press('button')
    expect(await said(page)).toEqual([{ username: 'ada', newPassword: 'secret' }])
    await page.inside('chrome.storage.session.clear()')
    await page.open('<form><input name="email"><input type="password" name="password"><input type="password" name="pin"><button>Sign up</button></form>')
    await type(page, { '[name=email]': 'ada', '[name=password]': 'secret', '[name=pin]': '1234' })
    await page.press('button')
    expect(await said(page)).toEqual([{ username: 'ada', newPassword: 'secret' }])
    await page.inside('chrome.storage.session.clear()')
    const secrets = ['a', 'b', 'c'].map((id) => `<label for="${id}">Password</label><input type="password" id="${id}">`)
    await page.open(`<form>${secrets.join('')}<button>Change</button></form>`)
    for (const [id, text] of Object.entries({ a: 'old', b: 'new', c: 'new' })) {
      await page.press(`[for=${id}]`)
      await page.type(text)
    }
    await page.press('button')
    expect((await said(page, 3)).at(-1)).toEqual({ password: 'old', newPassword: 'new' })
  })

  test('a number in several fields', async () => {
    const page = rig()
    await page.open('<form action="/in"><input type="tel" maxlength="3" id="a"><input type="tel" maxlength="7" id="b"><input type="password"><button>Sign in</button></form>')
    await type(page, { '#a': '123', '#b': '4567890', '[type=password]': 'secret' })
    await pressButton(page)
    expect(await said(page)).toEqual([{ username: '123 4567890', password: 'secret' }])
  })

  test('a username that the page has kept', async () => {
    const page = rig()
    await page.open(form.replace('<input', '<input value="ada"'))
    await type(page, { '[type=password]': 'secret' })
    await page.press('button')
    expect(await said(page)).toEqual([ada])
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

  test('nothing of what a page types that nobody has touched', async () => {
    const page = rig()
    const typing = `<p>Shop</p>${form.replace('action="/in"', 'onsubmit="return false"')}<script>
      const type = () => {
        for (const [at, text] of ['eve', 'made up'].entries()) {
          all('input')[at].select()
          document.execCommand('insertText', false, text)
        }
        all('button')[0].click()
        document.title = all('input').map(({ value }) => value)
      }
      setTimeout(type)
      onclick = ({ isTrusted }) => { if (isTrusted) setTimeout(type) }
    </script>`
    await page.open(typing)
    await expect.poll(() => page.inside('(await chrome.tabs.query({})).map(({ title }) => title)')).toContain('eve,made up')
    await page.open(typing)
    expect(await page.heard()).toEqual([])
    await page.press('p')
    expect(await said(page)).toEqual([{ username: 'eve', password: 'made up' }])
  })

  test('nothing of what is typed anywhere else', async () => {
    const page = rig()
    for (const html of ['<input name="q">', '<input type="email" name="address"><button>Subscribe</button>', '<input name="otp">', '<input name="cardnumber"><input type="password" name="cvv">']) {
      await page.open(`<form onsubmit="return false">${html}</form>`)
      await type(page, Object.fromEntries((await page.evaluate('all("input").map(({ name }) => name)')).map((name: string) => [`[name="${name}"]`, '492118'])))
      await page.key('Enter')
    }
    await page.open(`<form><input name="q"></form>${form}`)
    await type(page, { '[name=q]': 'shoes' })
    await typeAda(page)
    await page.press('button')
    expect(await said(page)).toEqual([ada])
  })
})
