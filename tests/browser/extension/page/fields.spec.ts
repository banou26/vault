import { expect, test } from '@playwright/test'

import { inBoth } from './rig'

/** Only a number in several fields is split at its spaces, so the username has some too. */
const values = { username: 'ada at home', password: 'the old one', newPassword: 'the new one', code: '492118' }
type Field = [gets: keyof typeof values | null, value: string, before: string]

const inRoot = (html: string) => `<div><template shadowrootmode="open">${html}</template></div>`
const boxes = '<input maxlength="1" inputmode="numeric" gets="code">'.repeat(6)
const others = ['search', 'recherche', 'firstName', 'last_name', 'given-name', 'family-name', 'surname', 'cc-number', 'cvv', 'cvc', 'securityCode', 'ssn', 'secretAnswer']

type Page = string | { html: string, path?: string, host?: string }
/** A page for each of these names. */
const each = (names: string, title: string, page: (name: string) => Page) => Object.fromEntries(names.split(' ').map((name) => [`${title} ${name}`, page(name)]))

/** `gets` is what a field should get, and `newPassword` is one that an edit has just made. Every other field stays as it was. */
const pages: Record<string, Page> = {
  'an ordinary form': '<form><input name="email" gets="username"><input type="password" gets="password"><button>Sign in</button></form>',
  'by autocomplete alone': '<input name="a"><input name="b" autocomplete="username webauthn" gets="username"><input name="c"><input name="d" type="password" autocomplete="current-password" gets="password">',
  'by labels alone': '<label>E-mail <input gets="username"></label><label>First name <input></label><label>Password <input type="password" gets="password"></label>',
  'by place alone': '<form><input name="branch" maxlength="3"><input name="acc-no" maxlength="7" gets="username"><input type="password" name="passnr" gets="password"><input name="note"></form>',
  'by labels that nobody sees': '<input aria-label="User" gets="username"><input aria-label="Password" type="password" gets="password">',
  'without a form, below other fields': '<input name="q"><input placeholder="Search"><input type="email"><div><input type="email" gets="username"><input type="password" gets="password"></div>',
  ...each('userId accountNo login_key phone identifiant', 'without a form, called', (name) => `<input name="q"><input id="${name}" gets="username"><input type="password" gets="password">`),
  'without a form, for a phone': '<input name="q"><input type="tel" gets="username"><input name="hotel"><input name="telegram"><input type="password" gets="password">',
  'beside fields that are none of our business': `<form><input name="accessno" gets="username">${others.map((name) => `<input name="${name}">`).join('')}<input type="password" gets="password"></form>`,
  ...each('password userPwd', 'a password that is shown, called', (name) => `<form><input name="user" gets="username"><input type="text" name="${name}" gets="password"></form>`),
  'a password that is shown, by autocomplete': '<form><input name="user" gets="username"><label for=":r1:">Password</label><input id=":r1:" autocomplete="current-password" gets="password"></form>',
  'a username whose label is wrong': '<form><label for="who">Login</label><input id="who" gets="username"><label for="who">Password</label><input type="password" gets="password"></form>',
  'a password that passes for a code': '<form><input name="user" gets="username"><input type="password" autocomplete="one-time-code" placeholder="Password" gets="password"></form>',
  'a password with a made-up id': '<form><input name="email" gets="username"><input type="password" id="kz4rb2fa" gets="password"></form>',
  'a sign-in that calls its password new': '<form><input name="login" gets="username"><input type="password" autocomplete="new-password" gets="password"></form>',

  'the first of two pages, by autocomplete': '<form><input name="q"></form><input name="i0116" type="email" autocomplete="username" gets="username"><button>Next</button>',
  'the first of two pages, by its button': '<form><input type="email" name="address" gets="username"><button>Log in</button></form>',
  'the first of two pages, by its label': '<label>Identifiant <input gets="username"></label><button>Suivant</button>',
  'the first of two pages, with a word about a code': { html: '<label>We send you a verification code <input type="email" gets="username"></label><button>Next</button>', path: '/login' },
  ...each('/login /Logon.aspx /users/sign_in /accounts/start /sso /forgot-password', 'the first of two pages, at', (path) => ({ html: '<input type="email" gets="username"><button>Next</button>', path })),
  ...each('id class name action', 'the first of two pages, by its', (name) => `<form ${name}="login"><input type="email" gets="username"><button>Next</button></form>`),
  'the first of two pages, by its host': { html: '<input type="email" gets="username"><button>Next</button>', host: 'login.shop.example' },
  'the first of two pages, by an address after a #': '<script>location.hash = "/login"</script><input type="email" gets="username"><button>Next</button>',
  'the second of two pages': '<input name="q"><b>ada@mail.example</b><input type="password" gets="password"><button>Next</button>',

  'a sign-up': '<form><input name="firstName"><input name="last_name"><input name="initial" maxlength="1"><input name="userName" gets="username"><input name="email"><input type="password" name="password" gets="newPassword"><input type="password" placeholder="Must hold 8 letters" gets="newPassword"></form>',
  'a sign-up with a phone number': '<form><input name="email" gets="username"><input type="tel" name="phone"><input type="password" gets="password"></form>',
  'a sign-up with a birthday': '<form><input name="email" gets="username"><input type="tel" maxlength="2"><input type="tel" maxlength="4"><input type="password" gets="password"></form>',
  'a sign-up by phone number, with a postcode': '<form><input type="tel" maxlength="5"><input type="tel" maxlength="11" gets="username"><input type="password" gets="password"></form>',
  'a number apart from another one': '<form><input type="tel" maxlength="3"><input type="tel"><input type="tel" maxlength="7" gets="username"><input type="password" gets="password"></form>',
  'a sign-up with further secrets': '<form><input name="email" gets="username"><input type="password" gets="newPassword"><input type="password" gets="newPassword"><input type="password" name="secAnswer"><input type="password" name="securityNumber"></form>',
  'a forgotten password, with a code': '<form><input name="email" gets="username"><input aria-label="Verification code from the e-mail" gets="code"><input type="password" gets="password"></form>',
  'a change of password, by autocomplete': '<form><input type="password" autocomplete="current-password" gets="password"><input type="password" autocomplete="new-password" gets="newPassword"></form>',
  'a change of password, by name': '<form><input type="password" name="oldpass" gets="password"><input type="password" name="pass" gets="newPassword"></form>',
  'a change of password, by place': '<form><input type="password" gets="password"><input type="password" gets="newPassword"><input type="password" gets="newPassword"></form>',
  'a change of password, the old one last': '<form><input type="password" gets="newPassword"><input type="password" gets="newPassword"><input type="password" autocomplete="current-password" gets="password"></form>',

  ...each('login_otp totpPin mfa code_2fa twoFactorToken authenticationCode verifyCode', 'a code in one field, called', (name) => `<form><input name="${name}" gets="code"><button>Verify</button></form>`),
  'a code in one field, by autocomplete': '<form><input autocomplete="one-time-code" gets="code"><button>Verify</button></form>',
  'a code that is typed like a password': '<form><input type="password" gets="password"><input type="password" name="smsOtp" gets="code"></form>',
  'a code that is called a security code': '<form><input type="tel" name="verificationCode" aria-label="Security code" gets="code"></form>',
  'a code in another language': '<form><label>Código de verificação<input name="codigo" gets="code"></label></form>',
  'a code that is asked for alone': '<form><input name="code" aria-label="Login code" gets="code"><button>Continue with login code</button></form>',
  'a code that is asked for alone, called a PIN': { html: '<input type="tel" name="Pin" id="idvPin" aria-label="コードを入力" gets="code">', path: '/v3/signin/challenge/ipp/verify' },
  'a code that is asked for alone, called an OTC': { html: '<input type="tel" name="otc" placeholder="コード" gets="code">', path: '/login' },
  'a PIN that is a password': { html: '<input type="password" name="pin" gets="password">', path: '/login' },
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
    <input type="password" style="position: absolute; left: -9999px"><input type="password" style="position: absolute; top: -9999px">
    <input type="password" style="width: 1px; padding: 0; border: 0"><input type="password" style="height: 1px; padding: 0; border: 0">
    <input name="user" gets="username"><input type="password" gets="password">
  </form>`,

  'a search field': { html: '<form action="/login"><input name="user" placeholder="Search"></form><input type="search" name="user">', path: '/login' },
  'something else that is asked for alone': { html: '<form><input name="q"></form><form><input name="postcode"></form>', path: '/login' },
  'a newsletter': { html: '<form><input type="email" name="email"><input type="submit" value="Subscribe"></form><form action="/newsletter"><input type="email"><button>Sign in for news</button></form>', path: '/login' },
  'an address on a page about something else': { html: '<form><input type="email"><button>Send me more</button></form>', path: '/designing/accessories/blog/index/authors' },
  'a message to somebody': { html: '<form><input name="name"><input name="email"><textarea></textarea></form>', path: '/login' },
  'an address for a delivery': '<form><input name="email" autocomplete="email"><input name="street" autocomplete="new-password"></form><form><input type="tel"></form>',
  'a payment': '<form><input name="cardnumber" autocomplete="cc-number"><input type="password" name="cvv" maxlength="3"></form><form><input name="owner"><input type="password" autocomplete="cc-csc"></form>',
}

inBoth((rig) => {
  for (const [name, page] of Object.entries(pages)) {
    test(name, async () => {
      const { html, ...where } = typeof page === 'string' ? { html: page } : page
      await rig().open(html, where)
      const wanted = await rig().evaluate('[...new Set(all("[gets]").map((field) => field.getAttribute("gets")))].sort()')
      const [seen] = await rig().look()
      expect((seen?.kinds ?? []).toSorted()).toEqual(wanted)
      const given = wanted.includes('newPassword') ? { ...values, password: values.newPassword, before: values.password } : values
      if (seen) expect((await rig().fill(seen, rig().address('', where), given)).toSorted()).toEqual(wanted)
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
