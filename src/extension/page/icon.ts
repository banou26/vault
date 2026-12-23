import { closest } from './fields'

const SIZE = 20

const make = () => {
  // each piece has its own style, and none is an image, since the rules of a page can forbid style sheets and images
  const lock = document.createElement('span')
  lock.style.cssText = `width: 16px; height: 16px; background: #f3f4f6;
    clip-path: path(evenodd, "M4 7V5a4 4 0 0 1 8 0v2h1v7H3V7zm2 0h4V5a2 2 0 0 0-4 0z")`
  const button = document.createElement('button')
  button.ariaLabel = 'Vault'
  button.tabIndex = -1
  // lies above everything in the page
  button.popover = 'manual'
  button.style.cssText = `all: initial; position: fixed; top: 0; left: 0; display: grid; place-items: center; width: ${SIZE}px; height: ${SIZE}px;
    border-radius: 5px; background: #15181c; forced-color-adjust: none; cursor: pointer`
  button.append(lock)
  // a name that no style and no script of a page asks for
  const host = document.createElement('vault-icon')
  host.style.setProperty('display', 'contents', 'important')
  host.attachShadow({ mode: 'closed' }).append(button)
  return { host, button }
}

let icon: ReturnType<typeof make> | undefined
let frame = 0

// a page would take a press on the icon for one outside of its dialog, and close it. So this listens before any script of the page does
for (const type of ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click']) {
  addEventListener(type, (event) => {
    if (event.composedPath()[0] !== icon?.host) return
    event.stopImmediatePropagation()
    if (type === 'mousedown') event.preventDefault() // the field keeps the keyboard
    if (type === 'click' && event.isTrusted) void chrome.runtime.sendMessage({ open: true })
  }, true)
}

/** Whether one of these is the first thing of the page there. */
const isFirst = (own: Element[], x: number, y: number): boolean => {
  const root = own[0]!.getRootNode() as Document | ShadowRoot
  const first = root.elementsFromPoint(x, y).find((one) => one !== icon!.host)
  // a shadow root in Firefox (159) leaves out what lies over it from outside
  return own.includes(first!) && (root instanceof Document || isFirst([root.host], x, y))
}

/** Puts the icon over the end of a field for as long as the field is empty and has the keyboard. */
export const showIcon = (field: HTMLInputElement) => {
  const { host, button } = (icon ??= make())
  const follow = () => {
    const { left, right, top, width, height } = field.getBoundingClientRect()
    if (!field.matches(':focus') || field.value || width < 4 * SIZE) return host.remove()
    // nothing outside of an open dialog can be pressed
    const home = closest(field, ':modal, :popover-open') ?? document.body
    if (host.parentNode !== home) {
      // at the end, or React 18 finds something that is not its own and draws the whole page again
      home.append(host)
      button.showPopover()
    }
    const { borderRightWidth, paddingRight } = getComputedStyle(field)
    const zoom = button.getBoundingClientRect().width / SIZE // that the page has set for itself
    let x = right / zoom - parseFloat(borderRightWidth) - parseFloat(paddingRight) - SIZE
    const y = (top + height / 2) / zoom - SIZE / 2
    // further in than a button of the page, and unseen while something hides the field
    const own = [field, ...(field.labels ?? [])]
    while (x > left / zoom && ![SIZE / 2, SIZE - 1].every((part) => isFirst(own, (x + part) * zoom, top + height / 2))) x -= SIZE
    button.style.visibility = x > left / zoom ? 'visible' : 'hidden'
    button.style.translate = `${x}px ${y}px`
    frame = requestAnimationFrame(follow)
  }
  cancelAnimationFrame(frame)
  follow()
}
