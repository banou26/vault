// What the tests ask in a page. `all` looks into open shadow roots too.
const all = (selector, root = document) =>
  [...root.querySelectorAll('*')].flatMap((element) => [...(element.matches(selector) ? [element] : []), ...(element.shadowRoot ? all(selector, element.shadowRoot) : [])])
const box = (element) => {
  if (!element) return null
  const { left, top, width, height } = element.getBoundingClientRect()
  return { left, top, width, height }
}

const icon = () => all('vault-icon')[0]

Object.assign(globalThis, {
  all,
  box,
  middle: (selector) => { const { left, top, width, height } = box(all(selector)[0]); return [left + width / 2, top + height / 2] },
  icon,
  // A page cannot look into it, so this asks where a press would meet it, now and in the next frame: up to each side of its square, and not beyond.
  isIconAt: async (left, top, size) => {
    const meets = ([x, y]) => document.elementFromPoint(left + x, top + y) === icon()
    const half = size / 2
    const isThere = () =>
      [[1, half], [size - 1, half], [half, 1], [half, size - 1]].every(meets) && ![[-1, half], [size + 1, half], [half, -1], [half, size + 1]].some(meets)
    return isThere() && new Promise((done) => requestAnimationFrame(() => done(isThere())))
  },
})
