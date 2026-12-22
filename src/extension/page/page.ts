import { forms, isField, kinds } from './fields'
import { showIcon } from './icon'

/** What a page tells the background: to wake up, a press on the icon, or what somebody typed to sign in. The site is `sender.origin`. */
export type Message = { wake: true } | { open: true } | { typed: Typed }
export type Typed = { username?: string, password?: string, newPassword?: string }

const formWith = (field: HTMLInputElement) => forms().find((form) => form.includes(field)) ?? []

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

const typed = new Set<HTMLInputElement>()

const send = () => {
  const last = [...typed].at(-1)
  if (!last) return
  const found = [...kinds(formWith(last).filter((field) => field.value))]
  const said = found.filter(([field, kind]) => kind === 'username' || (kind !== 'code' && typed.has(field)))
  if (said.some(([field]) => typed.has(field))) {
    void chrome.runtime.sendMessage({ typed: Object.fromEntries(said.map(([field, kind]) => [kind, field.value])) })
  }
  typed.clear()
}

addEventListener('focusin', onFocus, true)
addEventListener('input', (event) => {
  const [field] = event.composedPath()
  // a page can say this too, of what it put there itself
  if (!event.isTrusted || !isField(field)) return
  typed.add(field)
  if (!field.value) void getReady(field)
}, true)
addEventListener('click', (event) => {
  if (!isField(event.composedPath()[0])) send()
}, true)
addEventListener('keydown', (event) => {
  if (event.key === 'Enter') send()
}, true)
addEventListener('submit', send, true)
addEventListener('pagehide', send)
