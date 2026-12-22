import { expect, test } from '@playwright/test'

import { inBoth } from './rig'

const values = { username: 'ada@mail.example', password: 'the old one', newPassword: 'the new one', code: '492118' }
type Field = [gets: keyof typeof values | null, value: string, before: string]

const inRoot = (html: string) => `<div><template shadowrootmode="open">${html}</template></div>`
const boxes = '<input maxlength="1" inputmode="numeric" gets="code">'.repeat(6)

/** `gets` is what a field should get when all four values are asked for. Every other field stays as it was. */
const pages: Record<string, string | { html: string, path: string }> = {
  'an ordinary form': '<form><input name="email" gets="username"><input type="password" gets="password"><button>Sign in</button></form>',
  'by autocomplete alone': '<input name="a"><input name="b" autocomplete="username webauthn" gets="username"><input name="c"><input name="d" type="password" autocomplete="current-password" gets="password">',
  'by labels alone': '<label>E-mail <input gets="username"></label><label>First name <input></label><label>Password <input type="password" gets="password"></label>',
  'by place alone': '<form><input name="branch"><input name="accessno" gets="username"><input type="password" gets="password"><input name="note"></form>',
  'by labels that nobody sees': '<input aria-label="User" gets="username"><input aria-label="Password" type="password" gets="password">',
  'without a form, below other fields': '<input name="q"><input placeholder="Search"><input type="email"><div><input type="email" gets="username"><input type="password" gets="password"></div>',
  'a password that is shown': '<form><input name="user" gets="username"><input type="text" name="password" gets="password"></form>',
  'a sign-in that calls its password new': '<form><input name="login" gets="username"><input type="password" autocomplete="new-password" gets="password"></form>',

  'the first of two pages, by autocomplete': '<input name="q"><input name="i0116" type="email" autocomplete="username" gets="username"><button>Next</button>',
  'the first of two pages, by its button': '<form><input type="email" name="address" gets="username"><button>Log in</button></form>',
  'the first of two pages, by its address': { html: '<label>We send you a verification code <input type="email" gets="username"></label><button>Next</button>', path: '/login' },
  'the first of two pages, by an address after a #': '<script>location.hash = "/login"</script><input type="email" gets="username"><button>Next</button>',
  'the second of two pages': '<input name="q"><b>ada@mail.example</b><input type="password" gets="password"><button>Next</button>',

  'a sign-up': '<form><input name="firstName"><input name="last_name"><input name="initial" maxlength="1"><input name="userName" gets="username"><input name="email"><input type="password" name="password" gets="newPassword"><input type="password" name="confirm" gets="newPassword"></form>',
  'a change of password, by autocomplete': '<form><input type="password" autocomplete="current-password" gets="password"><input type="password" autocomplete="new-password" gets="newPassword"></form>',
  'a change of password, by name': '<form><input type="password" name="oldpass" gets="password"><input type="password" name="pass" gets="newPassword"></form>',
  'a change of password, by place': '<form><input type="password" gets="password"><input type="password" gets="newPassword"><input type="password" gets="newPassword"></form>',

  'a code in one field': '<form><input type="tel" name="login_otp" gets="code"><button>Verify</button></form>',
  'a code that is typed like a password': '<form><input type="password" gets="password"><input type="password" name="smsOtp" gets="code"></form>',
  'a code that is called a security code': '<form><input type="tel" name="verificationCode" aria-label="Security code" gets="code"></form>',
  'a code in a field that lies unseen over drawn boxes': '<p style="position: relative">_ _ _ _ _ _<input name="otp" style="opacity: 0; position: absolute; top: -20px" gets="code"></p>',
  'a code in six boxes': `<div>${boxes}</div>`,
  'a code in six boxes, the first open for more': `<input autocomplete="one-time-code" gets="code">${boxes.repeat(5 / 6)}`,
  'a code beside a password': '<form><input name="user" gets="username"><input type="password" gets="password"><input type="number" name="authCode" autocomplete="one-time-code" gets="code"></form>',

  'in an open shadow root': inRoot('<form><input name="user" gets="username"><input type="password" gets="password"></form>'),
  'each field in a shadow root of its own': `<form>${inRoot('<input name="k_nr" gets="username">')}${inRoot(inRoot('<input type="password" gets="password">'))}</form>`,
  'in a dialog': '<dialog><input name="user" gets="username"><input type="password" gets="password"></dialog><script>document.querySelector("dialog").showModal()</script>',
  'far down on a page that scrolls slowly': '<style>html { scroll-behavior: smooth }</style><form style="padding-top: 3000px"><input name="user" gets="username"><input type="password" gets="password"><div style="visibility: hidden"><input name="user"><input type="password"></div></form>',
  'under a label that floats': '<form><div style="position: relative"><input name="user" gets="username"><span style="position: absolute; inset: 0">User</span></div><input type="password" gets="password"></form>',
  'under a label that shows in its place': '<form><label>User<input name="user" style="opacity: 0" gets="username"></label><label>Password<input type="password" style="opacity: 0" gets="password"></label></form>',

  'decoys': `<form>
    <div style="display: none"><input name="user"><input type="password"></div>
    <div style="visibility: hidden"><input name="user"><input type="password"></div>
    <div style="opacity: 0"><input name="user"><input type="password"></div>
    <div style="height: 0; overflow: hidden"><input name="user"><input type="password"></div>
    <div style="clip-path: inset(50%)"><input name="user"><input type="password"></div>
    <input name="user" style="position: absolute; left: -9999px"><input type="password" style="position: absolute; left: -9999px">
    <input name="user" style="width: 1px; height: 1px; padding: 0; border: 0"><input type="password" style="width: 1px; height: 1px; padding: 0; border: 0">
    <input name="user" gets="username"><input type="password" gets="password">
  </form>`,

  'a search field': { html: '<form action="/login"><input name="user" placeholder="Search"></form><input type="search" name="user">', path: '/login' },
  'a newsletter': { html: '<form><input type="email" name="email"><input type="submit" value="Subscribe"></form><form action="/newsletter"><input type="email"><button>Sign in for news</button></form>', path: '/login' },
  'an address on a page about something else': { html: '<form><input type="email"><button>Send me more</button></form>', path: '/design/index/blog/index/authors' },
  'a message to somebody': { html: '<form><input name="name"><input name="email"><textarea></textarea></form>', path: '/login' },
  'an address for a delivery': '<form><input name="email" autocomplete="email"><input name="street" autocomplete="new-password"></form><form><input type="tel"></form>',
  'a payment': '<form><input name="cardnumber" autocomplete="cc-number"><input type="password" name="cvv" maxlength="3"></form><form><input name="owner"><input type="password" autocomplete="cc-csc"></form>',
}

inBoth((rig) => {
  for (const [name, page] of Object.entries(pages)) {
    test(name, async () => {
      const { html, path } = typeof page === 'string' ? { html: page, path: '/' } : page
      await rig().open(html, { path })
      const wanted = await rig().evaluate('[...new Set(all("[gets]").map((field) => field.getAttribute("gets")))]')
      const [seen] = await rig().look()
      expect(seen?.kinds ?? []).toEqual(wanted)
      if (seen) expect(await rig().fill(seen, rig().address(''), values)).toEqual(wanted)
      const fields: Field[] = await rig().evaluate('all("input").map((field) => [field.getAttribute("gets"), field.value, field.defaultValue])')
      const codes = fields.filter(([gets]) => gets === 'code')
      const right = fields.map((field) => {
        const [gets, , before] = field
        return !gets ? before : codes.length > 1 && gets === 'code' ? values.code[codes.indexOf(field)] : values[gets]
      })
      expect(fields.map(([, value]) => value)).toEqual(right)
    })
  }
})
