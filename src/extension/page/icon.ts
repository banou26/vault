import { closest } from './fields'

const SIZE = 20

/** Presses that a page takes for one outside of its dialog, which it would then close. */
const PRESS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'touchstart', 'touchend', 'click']

let icon: HTMLElement | undefined
let field: HTMLInputElement | undefined
let [x, y] = [0, 0]

// by the style of each element, since the page's own rules can forbid a style sheet, and never an image
const make = () => {
  const lock = document.createElement('span')
  lock.style.cssText = 'width: 16px; height: 16px; background: #f3f4f6; clip-path: path(evenodd, "M4 7V5a4 4 0 0 1 8 0v2h1v7H3V7zm2 0h4V5a2 2 0 0 0-4 0z")'
  const button = document.createElement('button')
  button.ariaLabel = 'Vault'
  button.tabIndex = -1
  button.style.cssText = `all: unset; display: grid; place-items: center; width: ${SIZE}px; height: ${SIZE}px; border-radius: 5px; background: #15181c; cursor: pointer`
  button.append(lock)
  const host = document.createElement('div')
  host.style.cssText = 'all: initial !important; position: fixed !important; top: 0 !important; left: 0 !important; z-index: 2147483647 !important'
  host.attachShadow({ mode: 'closed' }).append(button)
  for (const type of PRESS) {
    addEventListener(type, (event) => {
      if (event.composedPath()[0] !== host) return
      event.stopImmediatePropagation()
      if (type === 'mousedown') event.preventDefault() // the field keeps the keyboard
      if (type === 'click' && event.isTrusted) void chrome.runtime.sendMessage({ open: true })
    }, true)
  }
  return host
}

const follow = () => {
  icon ??= make()
  const { right, top, width, height } = field!.getBoundingClientRect()
  if (!field!.matches(':focus') || field!.value || width < 4 * SIZE) {
    icon.remove()
    field = undefined
    return
  }
  // a dialog lies above everything that is not in it
  const home = closest(field!, ':modal, :popover-open') ?? document.documentElement
  if (icon.parentNode !== home) home.append(icon)
  const { borderRightWidth, paddingRight } = getComputedStyle(field!)
  const now = icon.getBoundingClientRect()
  x += right - parseFloat(borderRightWidth) - parseFloat(paddingRight) - SIZE - now.left
  y += top + (height - SIZE) / 2 - now.top
  icon.style.setProperty('translate', `${x}px ${y}px`, 'important')
  requestAnimationFrame(follow)
}

/** Puts the icon over the end of a field for as long as the field is empty and has the keyboard. */
export const showIcon = (over: HTMLInputElement) => {
  const follows = !!field
  field = over
  if (!follows) follow()
}
