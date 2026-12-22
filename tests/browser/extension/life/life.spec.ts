import { test } from '@playwright/test'

import { ENTER, expect, inBoth, PASSWORD } from './rig'

const form = '<form action="/in" method="post"><input name="email"><input type="password"><button>Sign in</button></form>'

inBoth((rig) => {
  test('a whole life', async () => {
    const { own, popup, visit, sleep, ask } = rig()
    await expect.poll(own.text).toContain('Create a vault')
    await own.press('Create a vault')
    await own.type('Main password', PASSWORD)
    await own.type('Again', PASSWORD)
    await own.press('Create')
    await expect.poll(own.text).toContain('Pin Vault')

    // a sign-in with something new
    const shop = await visit(form)
    await shop.fill({ '[name=email]': 'ada', '[type=password]': 'first' })
    await shop.press('button')
    await expect.poll(popup.text).toContain('Save this login?')
    await popup.press('Save')
    await expect.poll(popup.isOpen).toBe(false)
    const { value: [login] } = await ask('list')
    expect(login.fields).toEqual({ name: new URL(await shop.evaluate('origin')).host, username: 'ada', password: 'first', [`site ${await shop.evaluate('origin')}`]: true })

    // the background was stopped, and the vault is still open
    await sleep()
    const again = await visit(form)
    await again.press('[name=email]')
    await again.pressIcon()
    await expect.poll(popup.text).toContain('ada')
    await popup.send()
    await expect.poll(again.values).toEqual(['ada', 'first'])
    await expect.poll(popup.isOpen).toBe(false)
    await again.type(ENTER)
    await expect.poll(again.text).toContain('Welcome')
  })
})
