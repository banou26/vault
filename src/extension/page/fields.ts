/** What a field of a sign-in is for. All other fields are none of our business. */
export type Kind = 'username' | 'password' | 'newPassword' | 'code'

const TYPES = ['text', 'email', 'tel', 'number', 'password']

// how a field calls itself
const USERNAME = /user|member|account|log.?in|mail|phone|mobile|identi|\btel\b/i
const CODE = /one.?time|\bt?otp|\b2fa|\bmfa|two.?factor|(verif|authenti).{0,12}(code|token)/i
const OTHER = /search|(first|last|given|family|sur).?name|\bcc-|cvv|cvc|csc|security.?code|\bssn|social.?sec/i
// how a form or a page calls itself
const SIGN_IN = /user.?(name|id)|log[ _-]?[io]n|\bsign[ _-]?in|identi|password|\baccounts?\b|\bauth(?!ors?\b)|\bsso\b/i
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

/** Read as attributes, since Firefox (153 and 159) answers '' for the property `autocomplete`. `userId` and `user_id` are two words. */
const words = (element: Element | null, names: string[], more: (string | null)[]) =>
  [...names.map((name) => element?.getAttribute(name)), ...more].join(' ').replace(/([a-z])(?=[A-Z])|_/g, '$1 ')
const wordsOf = (field: HTMLInputElement) =>
  words(field, ['type', 'autocomplete', 'name', 'id', 'placeholder', 'aria-label'], Array.from(field.labels ?? [], (label) => label.textContent))

export const isCode = (field: HTMLInputElement) => CODE.test(wordsOf(field))

/** A username that is asked for alone looks like any other address, for example one for a newsletter. */
const isToSignIn = (field: HTMLInputElement) => {
  const form = closest(field, 'form')
  const buttons = Array.from(form?.querySelectorAll('button, [type=submit]') ?? [], (button) => button.textContent || button.getAttribute('value'))
  const about = words(form, ['id', 'class', 'name', 'action'], [wordsOf(field), ...buttons])
  return !NEWS.test(about) && SIGN_IN.test([about, location.host, location.pathname, location.hash].join(' '))
}

/** What the fields of one form are for. The caller leaves out those that do not count, such as decoys. */
export const kinds = (all: HTMLInputElement[]) => {
  const fields = all.filter((field) => isCode(field) || !OTHER.test(wordsOf(field)))
  const boxes = fields.filter((field) => field.maxLength === 1)
  const codes = fields.filter((field) => (boxes.length > 3 && boxes.includes(field)) || (field.type !== 'email' && isCode(field)))

  // a page that shows a password changes the type of its field
  const isPassword = (field: HTMLInputElement) => field.type === 'password' || (field.type === 'text' && /passw|pwd/i.test(field.name + field.id))
  const passwords = fields.filter((field) => !codes.includes(field) && isPassword(field))
  // two are a new one and its repetition, unless one of them says that it is the old one
  const old = passwords.length === 2 ? passwords.find((field) => /old|current/i.test(wordsOf(field))) : passwords[0]

  const texts = fields.filter((field) => !codes.includes(field) && !passwords.includes(field))
  const likely = texts.filter((field) => USERNAME.test(wordsOf(field)))
  const isBefore = (field: HTMLInputElement) => fields.indexOf(field) < fields.indexOf(passwords[0]!)
  const username =
    texts.find((field) => /user.?name|webauthn/i.test(wordsOf(field))) ??
    likely.findLast(isBefore) ??
    texts.findLast((field) => isBefore(field) && closest(field, 'form')) ??
    likely.find((field) => fields.length === 1 && isToSignIn(field))

  const found = new Map<HTMLInputElement, Kind>()
  if (username) found.set(username, 'username')
  for (const field of passwords) found.set(field, field === old ? 'password' : 'newPassword')
  for (const field of codes) found.set(field, 'code')
  return found
}
