import { forms, isCode, type Kind, kinds } from './fields'

export type Values = { username?: string, password?: string, before?: string, code?: string }

const rootOf = (field: HTMLInputElement) => field.getRootNode() as Document | ShadowRoot
/** Not by `:focus`, which says no while the popup is open. No test here can tell: in their browsers every page has the keyboard. */
const hasKeyboard = (field: HTMLInputElement) => rootOf(field).activeElement === field

const middleOf = (field: HTMLInputElement) => {
  const { left, top, width, height } = field.getBoundingClientRect()
  return [left + width / 2, top + height / 2] as const
}
const isInView = (field: HTMLInputElement) => rootOf(field).elementsFromPoint(...middleOf(field)).includes(field)

const isOpaque = (element: Element) => element.checkVisibility({ opacityProperty: true })

/** A page hides fields to catch programs, or to get more than somebody meant to give. */
const isSeen = (field: HTMLInputElement) => {
  const { width, height } = field.getBoundingClientRect()
  if (width < 10 || height < 10 || !field.checkVisibility({ visibilityProperty: true })) return false
  // some are transparent, and show a label or the boxes of a code in their place
  if (![field, ...(field.labels ?? [])].some(isOpaque) && !isCode(field)) return false
  const [x, y] = middleOf(field)
  // the size of the window without its scrollbars, under which nothing of a page is found
  const isScrolledAway = x < 0 || y < 0 || x >= visualViewport!.width || y >= visualViewport!.height
  return isScrolledAway ? x + scrollX > 0 && y + scrollY > 0 : isInView(field)
}

const signIns = () => forms().map((form) => kinds(form.filter(isSeen))).filter((found) => found.size)

const type = (field: HTMLInputElement, value: string) => {
  field.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  if (!isInView(field)) return false
  field.focus()
  if (field.readOnly || field.disabled) return false
  field.select()
  // arrives like typing, in whatever field has the keyboard
  if (hasKeyboard(field)) document.execCommand('insertText', false, value)
  if (field.value !== value) {
    field.value = value
    for (const name of ['input', 'change']) field.dispatchEvent(new Event(name, { bubbles: true }))
  }
  return !!field.value
}

const look = () => ({ origin: self.origin, kinds: [...new Set(signIns().flatMap((found) => [...found.values()]))] })

const fill = (address: string, { username, password, before = password, code }: Values): Kind[] => {
  // 'null' stands for a frame that belongs to no site, and for every address that is none of the web, such as one of an app
  if (self.origin === 'null' || self.origin !== new URL(address).origin) return []
  const all = signIns()
  const wanted =
    all.find((found) => [...found.keys()].some(hasKeyboard)) ??
    all.find((found) => [...found.values()].some((kind) => (kind === 'password' && password) || (kind === 'code' && code))) ??
    all[0]
  if (!wanted) return []
  const fieldsOf = Map.groupBy(wanted.keys(), (field) => wanted.get(field)!)
  const given: Record<Kind, string | undefined> = {
    username,
    // only a page that asks for both gets the one from before an edit, and nothing new when they are the same
    password: fieldsOf.has('newPassword') ? before : password,
    newPassword: fieldsOf.has('password') && before === password ? undefined : password,
    code,
  }
  const filled = new Set<Kind>()
  for (const [kind, fields] of fieldsOf) {
    const value = given[kind] ?? ''
    fields.forEach((field, at) => {
      const part =
        // a number that has no parts goes into the last field
        kind === 'username' && fields.length > 1 ? value.split(' ').at(at - fields.length) :
        // a code can have a box for each digit
        kind === 'code' && fields.length === value.length ? value[at] :
        value
      if (part && type(field, part)) filled.add(kind)
    })
  }
  return [...filled]
}

declare global {
  var vault: { look: typeof look, fill: typeof fill }
}
globalThis.vault = { look, fill }
