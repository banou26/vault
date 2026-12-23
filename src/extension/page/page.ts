import { formWith, isField, kinds } from './fields'
import { showIcon } from './icon'

/** What a page tells the background: to wake up, a press on the icon, or what somebody typed to sign in. The site is `sender.origin`. */
export type Message = { wake: true } | { open: true } | { typed: Typed }
export type Typed = { username?: string, password?: string, newPassword?: string }

const getReady = async (field: HTMLInputElement) => {
  if (!kinds(formWith(field).filter((other) => other.checkVisibility({ visibilityProperty: true }))).has(field)) return
  // a background that still sleeps hears nothing from a page that goes away
  void chrome.runtime.sendMessage({ wake: true })
  const { icon } = await chrome.storage.local.get({ icon: true })
  if (icon) showIcon(field)
}

const onFocus = (event: Event) => {
  const [field, ...around] = event.composedPath()
  // a move inside of a shadow root is not heard outside of it
  for (const node of around) if (node instanceof ShadowRoot) node.addEventListener('focusin', onFocus)
  if (isField(field)) void getReady(field)
}

/** Fields that somebody typed into, and those of them that nothing was said about since. */
const typed = new WeakSet<HTMLInputElement>()
const fresh = new Set<HTMLInputElement>()

const send = () => {
  const last = [...fresh].at(-1)
  if (!last) return
  const found = [...kinds(formWith(last).filter((field) => field.value))]
  const said = found.filter(([field, kind]) => kind === 'username' || (kind !== 'code' && typed.has(field)))
  // a page that nobody has touched can type too, and press its own button
  if (navigator.userActivation.hasBeenActive && said.some(([field]) => fresh.has(field))) {
    const username = said.filter(([, kind]) => kind === 'username').map(([field]) => field.value).join(' ')
    // from the last to the first, so that the first new password stays: after it come its repetition or a PIN
    const all = said.toReversed().map(([field, kind]) => [kind, kind === 'username' ? username : field.value])
    void chrome.runtime.sendMessage({ typed: Object.fromEntries(all) })
  }
  fresh.clear()
}

window.addEventListener('focusin', onFocus, true)
window.addEventListener('input', (event) => {
  const [field] = event.composedPath()
  // a page can say this too, of what it put there itself
  if (!event.isTrusted || !isField(field)) return
  typed.add(field)
  fresh.add(field)
  if (!field.value) void getReady(field)
}, true)
window.addEventListener('click', (event) => {
  if (!isField(event.composedPath()[0])) send()
}, true)
window.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') send()
}, true)
window.addEventListener('submit', send, true)
window.addEventListener('pagehide', send)
