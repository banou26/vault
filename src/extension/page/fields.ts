/** What a field of a sign-in is for. All other fields are none of our business. */
export type Kind = 'username' | 'password' | 'newPassword' | 'code'

const TYPES = ['text', 'email', 'tel', 'number', 'password']

// how a field calls itself
const USERNAME = /user|account|login|mail|phone|identi|\btel\b/i
const PASSWORD = /passw|pwd/i
const NO_PASSWORD = /mail|user.?name|hint|code/i
const CODE = /one.?time|\b(t?otp|2fa|mfa)|two.?factor|(verif|authenti).{0,12}code|c[oó]d.{0,12}v[eé]rif/i
const OTHER = /search|recherch|(first|last|given|family|sur).?name|\bcc-|cv[cv]|security.?(code|number)|answer|\bssn/i
// how a form or a page calls itself
const SIGN_IN = /log[ _-]?[io]n|\bsign[ _-]?in|identi|password|account|\bsso/i
const NEWS = /news|subscri/i

export const isField = (node: unknown): node is HTMLInputElement => node instanceof HTMLInputElement && TYPES.includes(node.type)

const fieldsIn = (root: ParentNode): HTMLInputElement[] =>
  Array.from(root.querySelectorAll('*')).flatMap((element) => (isField(element) ? element : element.shadowRoot ? fieldsIn(element.shadowRoot) : []))

/** Goes on outside of the shadow roots that an element is in. */
export const closest = (element: Element, selector: string): Element | null => {
  const root = element.getRootNode()
  return element.closest(selector) ?? (root instanceof ShadowRoot ? closest(root.host, selector) : null)
}

/** The fields of a page in its order, form by form, those in open shadow roots included. The ones without a form count as one. */
export const forms = () => [...Map.groupBy(fieldsIn(document), (field) => closest(field, 'form')).values()]
/** The same for one field. Only one without a form needs a look at the whole page, which takes Firefox 40 ms for 20,000 elements. */
export const formWith = (field: HTMLInputElement) => {
  const form = closest(field, 'form')
  return fieldsIn(form ?? document).filter((other) => closest(other, 'form') === form)
}

/** `userId` and `user_id` are two words. */
const words = (element: Element | null, names: string[], ...more: (string | null | undefined)[]) =>
  [...names.map((name) => element?.getAttribute(name)), ...more].join(' ').replace(/([a-z])(?=[A-Z])|_/g, '$1 ')
/**
 * Without what says nothing: pages put `new-password` on any field, and `one-time-code` on a password, so that no browser fills it.
 * Read as an attribute, since Firefox (153 and 159) answers '' for the property.
 */
const autocomplete = (field: HTMLInputElement) =>
  field.getAttribute('autocomplete')?.replace(field.type === 'password' ? /new-password|one-time-code/ : 'new-password', '')
const ownWords = (field: HTMLInputElement) => words(field, ['name', 'id', 'placeholder', 'aria-label'], autocomplete(field))
const wordsOf = (field: HTMLInputElement) => [ownWords(field), ...Array.from(field.labels ?? [], (label) => label.textContent)].join(' ')
const says = (what: RegExp) => (field: HTMLInputElement) => what.test(`${field.type} ${wordsOf(field)}`)

export const isCode = (field: HTMLInputElement) => field.type !== 'email' && says(CODE)(field)

/** A part of a number: short, and for digits. */
const isPart = ({ type, inputMode, maxLength }: HTMLInputElement) => /tel|num/.test(`${type} ${inputMode}`) && maxLength > 0 && maxLength <= 10

/** What each password said while it was hidden: a page that shows one changes the type of its field, and can use that field for something else later. */
const hidden = new WeakMap<HTMLInputElement, string>()
const isPassword = (field: HTMLInputElement) => {
  if (field.type === 'password') hidden.set(field, wordsOf(field))
  // not by its label, which can be wrong: then the password would show in a field for something else
  const own = ownWords(field)
  return hidden.get(field) === wordsOf(field) || (field.type === 'text' && PASSWORD.test(own) && !NO_PASSWORD.test(own))
}

/** What is asked for alone looks like anything else, for example an address for a newsletter. */
const isToSignIn = (field: HTMLInputElement) => {
  const form = closest(field, 'form')
  const buttons = Array.from(form?.querySelectorAll('button, [type=submit]') ?? [], (button) => button.textContent || button.getAttribute('value'))
  const about = words(form, ['id', 'class', 'name', 'action'], wordsOf(field), ...buttons)
  return !NEWS.test(about) && SIGN_IN.test([about, location.host, location.pathname, location.hash].join(' '))
}

/**
 * What the fields of one form are for. The caller leaves out those that do not count, such as decoys.
 * A number such as that of an account can have a field for each of its parts. Then each of them is a username, and a space joins them.
 */
export const kinds = (all: HTMLInputElement[]) => {
  const fields = all.filter((field) => isCode(field) || !says(OTHER)(field))
  const isAlone = fields.length === 1 && isToSignIn(fields[0]!)
  const isAloneCode = (field: HTMLInputElement) => isAlone && !['email', 'password'].includes(field.type) && says(/\b(code|pin|otc)/i)(field)
  const boxes = fields.filter((field) => field.maxLength === 1)
  const codes = fields.filter((field) => isCode(field) || isAloneCode(field) || (boxes.length > 3 && boxes.includes(field)))

  const passwords = fields.filter((field) => !codes.includes(field) && isPassword(field))
  // where none says that it is the old one, two are a new one and its repetition, and of more the first is the old one
  const old = passwords.find(says(/\bold|current/i)) ?? (passwords.length === 2 ? undefined : passwords[0])

  const texts = fields.filter((field) => !codes.includes(field) && !passwords.includes(field))
  const before = texts.filter((field) => fields.indexOf(field) < fields.indexOf(passwords[0]!))
  const username =
    texts.find(says(/user.?name/i)) ??
    before.findLast(says(/mail/i)) ??
    before.findLast(says(USERNAME)) ??
    before.findLast((field) => closest(field, 'form')) ??
    texts.find((field) => isAlone && says(USERNAME)(field))
  // all that stand right before the password
  const parts = before.slice(before.findLastIndex((field) => !isPart(field)) + 1)

  const found = new Map<HTMLInputElement, Kind>()
  if (username) for (const field of parts.includes(username) ? parts : [username]) found.set(field, 'username')
  for (const field of passwords) found.set(field, field === old ? 'password' : 'newPassword')
  for (const field of codes) found.set(field, 'code')
  return found
}
