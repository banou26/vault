import { expect, test } from '@playwright/test'

import { ENTER, inBoth, PASSWORD } from './rig'

const form = '<form action="/in" method="post"><input name="email"><input type="password"><button>Sign in</button></form>'

inBoth((rig) => {
  test('a whole life', async () => {
    const { own, popup, visit, sleep, ask, originOf } = rig()
    await expect.poll(own.text).toContain('Agree')
    await own.press('Agree')
    await own.press('Create a vault')
    await own.type('Main password', PASSWORD)
    await own.type('Again', PASSWORD)
    await own.press('Create')
    await expect.poll(own.text).toContain('Import')

    // a sign-in with something new
    const first = await visit(form)
    await first.fill({ '[name=email]': 'ada', '[type=password]': 'first' })
    await first.press('button')
    await expect.poll(popup.text).toContain('Save this login?')
    await popup.press('Save')
    await expect.poll(popup.isOpen).toBe(false)
    const { value: [{ id, fields }] } = await ask('list')
    const site = originOf('shop.example')
    expect(fields).toEqual({ name: new URL(site).host, username: 'ada', password: 'first', [`site ${site}`]: true })

    // the background was stopped, and the vault is still open
    await sleep()
    const second = await visit(form)
    await second.press('[name=email]')
    await second.pressIcon()
    await expect.poll(popup.text).toContain('ada')
    await popup.send()
    await expect.poll(second.values).toEqual(['ada', 'first'])
    await expect.poll(popup.isOpen).toBe(false)
    await second.type(ENTER)
    await expect.poll(second.text).toContain('Welcome')

    // locked, also after the background was stopped
    await ask('lock')
    await expect.poll(own.text).toContain('Unlock')
    await sleep()
    const third = await visit(form)
    await third.press('[name=email]')
    await third.pressIcon()
    await expect.poll(popup.text).toContain('Unlock')
    await popup.type('Main password', 'another password')
    await popup.press('Unlock')
    await expect.poll(popup.text).toContain('Wrong password')
    expect(await third.values()).toEqual(['', ''])
    await popup.type('Main password', PASSWORD)
    await popup.press('Unlock')
    await expect.poll(popup.text).toContain('ada')
    await expect.poll(own.text).toContain('Import')
    await popup.send()
    await expect.poll(third.values).toEqual(['ada', 'first'])

    // a new password, which the website asks for beside the old one
    await third.go(third.address('<form action="/in" method="post"><input type="password" id="old"><input type="password" id="new"><input type="password" id="again"><button>Change</button></form>'))
    await third.fill({ '#old': 'first', '#new': 'second', '#again': 'second' })
    await third.press('button')
    await expect.poll(popup.text).toContain('Update the password?')
    await popup.press('Update')
    await expect.poll(async () => (await ask('list')).value).toEqual([{ id, deleted: false, fields: { ...fields, password: 'second' } }])
    expect((await ask('earlier', id)).value).toMatchObject([{ field: 'password', value: 'first' }])
  })
})
