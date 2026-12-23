import { expect, test } from '@playwright/test'

import { inBoth, type Rig, STYLE } from './rig'

const form = '<form><input name="email"><input type="password"><button>Sign in</button></form>'

/** Where it belongs: at the end of the room for text, in the middle of the field's height. */
const place = (page: Rig, selector: string, padding = 12, zoom = 1): Promise<[left: number, top: number, size: number]> =>
  page.evaluate(`(({ left, top, width, height }) => [left + width - ${(2 + padding + 20) * zoom}, top + height / 2 - ${10 * zoom}, ${20 * zoom}])(box(all('${selector}')[0]))`)
/** There, and still there in the next frame. */
const isIn = (page: Rig, ...where: [selector: string, padding?: number, zoom?: number]) =>
  expect.poll(async () => page.evaluate(`((at) => isIconAt(...at) && new Promise((done) => requestAnimationFrame(() => done(isIconAt(...at)))))(${JSON.stringify(await place(page, ...where))})`)).toBe(true)
const isGone = (page: Rig) => expect.poll(() => page.evaluate('!icon()')).toBe(true)
/** Long enough for an icon to turn up. */
const wait = () => new Promise((done) => setTimeout(done, 300))
const pressIcon = async (page: Rig) => {
  const [left, top] = await place(page, 'input')
  await page.pressAt(left + 10, top + 10)
}
const presses = async (page: Rig) => (await page.heard()).filter((message: object) => 'open' in message)

inBoth((rig) => {
  test.beforeEach(async () => {
    await rig().open('')
    await rig().inside('chrome.storage.session.clear()')
  })

  test('is in the field that has the keyboard, and gone without a trace after', async () => {
    const page = rig()
    await page.open(`${form}<script>
      changes = 0
      new MutationObserver((all) => { changes += all.length }).observe(document, { subtree: true, childList: true, attributes: true })
      addEventListener('focusin', (event) => event.stopImmediatePropagation(), true)
    </script>`)
    const before = await page.evaluate('document.documentElement.outerHTML')
    await wait()
    await isGone(page)
    await page.press('input')
    await isIn(page, 'input')
    expect(await page.evaluate('icon() === document.body.lastChild')).toBe(true)
    await page.key('Tab')
    await isIn(page, '[type=password]')
    await wait()
    await page.key('Tab')
    await isGone(page)
    expect(await page.evaluate('document.documentElement.outerHTML')).toBe(before)
    // it came and went, at most once for each field
    expect(await page.evaluate('changes')).toBeLessThanOrEqual(4)
  })

  test('makes room for what is typed', async () => {
    const page = rig()
    await page.open(form)
    await page.press('input')
    await isIn(page, 'input')
    await page.key('a')
    await isGone(page)
    await page.key('Backspace')
    await isIn(page, 'input')
  })

  test('stays with a field that moves', async () => {
    const page = rig()
    await page.open(`<div style="height: 300px; overflow: auto"><p id="above"></p>${form}<p style="height: 3000px"></p></div><p style="height: 3000px"></p>`)
    await page.press('input')
    await isIn(page, 'input')
    for (const move of ['above.style.height = "90px"', 'scrollTo(0, 30)', 'all("div")[0].scrollTop = 40', 'all("form")[0].style.transform = "translate(50px, 20px)"']) {
      const before = await place(page, 'input')
      await page.evaluate(`void (${move})`)
      expect(await place(page, 'input'), move).not.toEqual(before)
      await isIn(page, 'input')
    }
    for (const zoom of [0.8, 2.5]) {
      await page.evaluate(`void (document.documentElement.style.zoom = ${zoom})`)
      await isIn(page, 'input', 12, zoom)
    }
  })

  test('stands beside a button of the page, and is unseen while something hides the field', async () => {
    const page = rig()
    const style = `${STYLE}<style>
      div { position: relative; width: 280px }
      button { position: absolute; right: 27px; top: 7px; width: 24px; height: 24px; z-index: 2 }
      [for] { position: absolute; inset: 0; z-index: 1 }
    </style>`
    const field = '<input type="password" id="password"><button type="button">o</button>'
    const inside = `<template shadowrootmode="open">${style}<div>${field}</div></template>`
    for (const html of [field, `<label>${field}</label>`, `<label for="password"></label>${field}`, inside]) {
      await page.open(`${style}<div>${html}</div>`)
      await page.press('input')
      await isIn(page, 'input', 52)
    }
    await page.evaluate(`void document.body.insertAdjacentHTML('beforeend', '<p style="position: fixed; inset: 0; margin: 0; z-index: 9">This site uses cookies</p>')`)
    const isMet = `(({ left, top, width, height }) => Array.from({ length: width }, (_, x) => document.elementFromPoint(left + x, top + height / 2)).includes(icon()))(box(all('input')[0]))`
    await expect.poll(() => page.evaluate(isMet)).toBe(false)
    await page.evaluate(`all('p')[0].remove()`)
    await isIn(page, 'input', 52)
  })

  test('opens the popup, and the page hears nothing of it', async () => {
    const page = rig()
    await page.open(`${form}<p>Shop</p><script>
      heard = []
      const names = ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click', 'blur', 'focus']
      for (const name of names) addEventListener(name, () => heard.push(name), true)
    </script>`)
    await page.press('input')
    await isIn(page, 'input')
    for (const press of [page.pressAt, page.touchAt]) {
      await page.evaluate('heard = []')
      const [left, top] = await place(page, 'input')
      await press(left + 10, top + 10)
      await expect.poll(() => presses(page)).toEqual([{ origin: new URL(page.address('')).origin, open: true }])
      expect(await page.evaluate('[heard, document.activeElement.name]')).toEqual([[], 'email'])
      await isIn(page, 'input')
      await page.inside('chrome.storage.session.clear()')
    }
    // the page does hear both of them elsewhere
    const [left, top] = await page.evaluate('middle("p")')
    await page.touchAt(left, top)
    await expect.poll(() => page.evaluate('heard')).toEqual(expect.arrayContaining(['touchstart', 'touchend', 'click']))
  })

  test('does nothing when the page presses it', async () => {
    const page = rig()
    await page.open(form)
    await page.press('input')
    await isIn(page, 'input')
    await page.evaluate('["pointerdown", "mousedown", "pointerup", "mouseup", "click"].map((name) => icon().dispatchEvent(new MouseEvent(name, { bubbles: true, composed: true })))')
    await wait()
    expect(await presses(page)).toEqual([])
    await pressIcon(page)
    await expect.poll(() => presses(page)).toHaveLength(1)
  })

  test('is not where the Tab key goes', async () => {
    const page = rig()
    await page.open(`<input type="password"><script>
      heard = []
      addEventListener('focusin', ({ target }) => heard.push(target.localName))
    </script>`)
    await page.press('input')
    await isIn(page, 'input')
    await page.key('Tab')
    await wait()
    expect(await page.evaluate('[...new Set(heard)]')).toEqual(['input'])
  })

  test('can be switched off', async () => {
    const page = rig()
    await page.inside('chrome.storage.local.set({ icon: false })')
    try {
      await page.open(form)
      await page.press('input')
      await wait()
      await isGone(page)
    } finally {
      await page.inside('chrome.storage.local.remove("icon")')
    }
    await page.key('Tab')
    await isIn(page, '[type=password]')
  })

  test('has a name, and its own colours where the system sets those of a page', async () => {
    const page = rig()
    await page.forceColours(true)
    try {
      await page.open(form)
      await page.press('input')
      await isIn(page, 'input')
      const colours = '[button, button.firstChild].map((part) => getComputedStyle(part).backgroundColor)'
      expect(await page.peek(`[button.ariaLabel, ...${colours}]`)).toEqual(['Vault', 'rgb(21, 24, 28)', 'rgb(243, 244, 246)'])
      expect(await page.evaluate('matchMedia("(forced-colors: active)").matches')).toBe(true)
    } finally {
      await page.forceColours(false)
    }
  })

  test('is drawn in a page that forbids styles and images', async () => {
    const page = rig()
    await page.open(form, { path: '/strict' })
    await page.press('input')
    await isIn(page, 'input', 2)
  })

  test('changes nothing in the layout of the page, whose own styles do not reach it', async () => {
    const page = rig()
    const style = `<style>
      * { margin: 3px; position: relative }
      :first-child { padding: 20px }
      :not(:defined) { display: none !important; visibility: hidden }
      ::backdrop { background: red }
      main { position: fixed; inset: 0; z-index: 2147483647 }
      dialog { display: grid; gap: 9px }
    </style>`
    for (const html of [`<main>${form}</main>`, `<dialog>${form}</dialog><script>all('dialog')[0].showModal()</script>`]) {
      await page.open(style + html)
      // a dialog that opens gives its first field the keyboard
      await page.evaluate('document.activeElement.blur()')
      await isGone(page)
      const layout = 'all("body, body *:not(vault-icon)").map(box)'
      const before = await page.evaluate(layout)
      await page.press('input')
      await isIn(page, 'input', 20)
      expect(await page.evaluate(layout)).toEqual(before)
    }
  })

  for (const [kind, tag, show] of [['dialog', '<dialog id="around">', 'showModal'], ['popover', '<div id="around" popover>', 'showPopover']]) {
    test(`can be pressed in a ${kind}, which stays open`, async () => {
      const page = rig()
      await page.open(`<style>#around { transform: translate(40px, 30px); overflow: hidden }</style>${tag}${form}<script>
        around.${show}()
        addEventListener('pointerdown', ({ target }) => { if (!all('form')[0].contains(target)) around.remove() }, true)
      </script>`)
      await page.press('input')
      await isIn(page, 'input')
      await pressIcon(page)
      await expect.poll(() => presses(page)).toHaveLength(1)
      expect(await page.evaluate('all("#around:is(:modal, :popover-open)").length')).toBe(1)
    })
  }

  test('follows the keyboard inside of a shadow root', async () => {
    const page = rig()
    await page.open(`<div><template shadowrootmode="open">${STYLE}${form}</template></div>`)
    await page.press('input')
    await isIn(page, 'input')
    await page.key('Tab')
    await isIn(page, '[type=password]')
  })

  test('is not in the boxes of a code, nor in fields that are none of our business', async () => {
    const page = rig()
    const hidden = '<div style="visibility: hidden"><input type="password"></div>'
    const others = `<form><input name="q"></form><form><input type="email"><button>Subscribe</button>${hidden}</form>`
    const news = '<input type="email" name="news">'
    await page.open(`${'<input maxlength="1" style="width: 40px">'.repeat(6)}${others}${news}<form><input name="user"><input type="password"></form>`)
    for (const selector of ['input', '[name=q]', '[type=email]', '[name=news]']) {
      await page.press(selector)
      await wait()
      expect(await page.evaluate('!icon()'), selector).toBe(true)
    }
    await page.press('[name=user]')
    await isIn(page, '[name=user]')
  })
})
