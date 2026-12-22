import { expect, test } from '@playwright/test'

import { inBoth, type Rig, STYLE } from './rig'

const form = '<form><input name="email"><input type="password"><button>Sign in</button></form>'

const icon = (page: Rig) => page.evaluate('box(icon())')
/** Where it belongs: at the end of the room for text, in the middle of the field's height. */
const place = (page: Rig, selector: string) =>
  page.evaluate(`(({ left, top, width, height }) => ({ left: left + width - 2 - 12 - 20, top: top + height / 2 - 10, width: 20, height: 20 }))(box(all('${selector}')[0]))`)
const hasIcon = async (page: Rig, selector: string) => {
  const field = await place(page, selector)
  await expect.poll(() => icon(page)).toEqual(field)
}
/** Long enough for an icon to turn up. */
const wait = () => new Promise((done) => setTimeout(done, 300))
const pressIcon = async (page: Rig) => {
  const { left, top } = await icon(page)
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
    await page.open(form)
    const before = await page.evaluate('document.documentElement.outerHTML')
    expect(await icon(page)).toBe(null)
    await page.press('input')
    await hasIcon(page, 'input')
    await page.key('Tab')
    await hasIcon(page, '[type=password]')
    await page.key('Tab')
    await expect.poll(() => icon(page)).toBe(null)
    expect(await page.evaluate('document.documentElement.outerHTML')).toBe(before)
  })

  test('makes room for what is typed', async () => {
    const page = rig()
    await page.open(form)
    await page.press('input')
    await hasIcon(page, 'input')
    await page.key('a')
    await expect.poll(() => icon(page)).toBe(null)
    await page.key('Backspace')
    await hasIcon(page, 'input')
  })

  test('stays with a field that moves', async () => {
    const page = rig()
    await page.open(`<div style="height: 300px; overflow: auto"><p id="above"></p>${form}<p style="height: 3000px"></p></div><p style="height: 3000px"></p>`)
    await page.press('input')
    await hasIcon(page, 'input')
    for (const move of ['above.style.height = "90px"', 'scrollTo(0, 30)', 'all("div")[0].scrollTop = 40', 'all("form")[0].style.transform = "translate(50px, 20px)"']) {
      const before = await icon(page)
      await page.evaluate(`void (${move})`)
      await hasIcon(page, 'input')
      expect(await icon(page), move).not.toEqual(before)
    }
  })

  test('opens the popup, and the page hears nothing of it', async () => {
    const page = rig()
    await page.open(`${form}<script>heard = []; for (const name of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'blur', 'focus']) document.addEventListener(name, () => heard.push(name), true)</script>`)
    await page.press('input')
    await hasIcon(page, 'input')
    await page.evaluate('heard = []')
    await pressIcon(page)
    await expect.poll(() => presses(page)).toEqual([{ origin: new URL(page.address('')).origin, open: true }])
    expect(await page.evaluate('[heard, document.activeElement.name]')).toEqual([[], 'email'])
    await hasIcon(page, 'input')
  })

  test('does nothing when the page presses it', async () => {
    const page = rig()
    await page.open(form)
    await page.press('input')
    await hasIcon(page, 'input')
    await page.evaluate('["pointerdown", "mousedown", "pointerup", "mouseup", "click"].map((name) => icon().dispatchEvent(new MouseEvent(name, { bubbles: true, composed: true })))')
    await wait()
    expect(await presses(page)).toEqual([])
    await pressIcon(page)
    await expect.poll(() => presses(page)).toHaveLength(1)
  })

  test('can be switched off', async () => {
    const page = rig()
    await page.inside('chrome.storage.local.set({ icon: false })')
    try {
      await page.open(form)
      await page.press('input')
      await wait()
      expect(await icon(page)).toBe(null)
    } finally {
      await page.inside('chrome.storage.local.remove("icon")')
    }
    await page.key('Tab')
    await hasIcon(page, '[type=password]')
  })

  test('is drawn in a page that forbids styles and images', async () => {
    const page = rig()
    await page.open(form, { path: '/strict' })
    await page.press('input')
    await expect.poll(() => icon(page)).toMatchObject({ width: 20, height: 20 })
    const [field, there] = [await page.evaluate('box(all("input")[0])'), await icon(page)]
    expect(there.left).toBeGreaterThan(field.left + field.width / 2)
    expect(there.left + 20).toBeLessThanOrEqual(field.left + field.width)
  })

  test('changes nothing in the layout of the page', async () => {
    const page = rig()
    await page.open(`<style>* { margin: 3px; position: relative } :last-child { margin-top: 20px } div { display: none !important }</style>${form}`)
    const layout = 'all("body, body *").map(box)'
    const before = await page.evaluate(layout)
    await page.press('input')
    await expect.poll(() => icon(page)).toMatchObject({ width: 20, height: 20 })
    expect(await page.evaluate(layout)).toEqual(before)
  })

  test('can be pressed in a dialog, which stays open', async () => {
    const page = rig()
    await page.open(`<style>::backdrop { background: red } dialog { transform: translate(40px, 30px); overflow: hidden }</style><dialog>${form}</dialog><script>all('dialog')[0].showModal(); document.addEventListener('pointerdown', ({ target }) => { if (!all('form')[0].contains(target)) all('dialog')[0].close() }, true)</script>`)
    await page.press('input')
    await hasIcon(page, 'input')
    await pressIcon(page)
    await expect.poll(() => presses(page)).toHaveLength(1)
    expect(await page.evaluate('all("dialog")[0].open')).toBe(true)
  })

  test('follows the keyboard inside of a shadow root', async () => {
    const page = rig()
    await page.open(`<div><template shadowrootmode="open">${STYLE}${form}</template></div>`)
    await page.press('input')
    await hasIcon(page, 'input')
    await page.key('Tab')
    await hasIcon(page, '[type=password]')
  })

  test('is not in the boxes of a code, nor in fields that are none of our business', async () => {
    const page = rig()
    await page.open(`${'<input maxlength="1" style="width: 40px">'.repeat(6)}<form><input name="q"></form><form><input type="email"><button>Subscribe</button></form><form><input name="user"><input type="password"></form>`)
    for (const selector of ['input', '[name=q]', '[type=email]']) {
      await page.press(selector)
      await wait()
      expect(await icon(page), selector).toBe(null)
    }
    await page.press('[name=user]')
    await hasIcon(page, '[name=user]')
  })
})
