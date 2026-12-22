// What the tests ask in a page. `all` looks into open shadow roots too.
const all = (selector, root = document) =>
  [...root.querySelectorAll('*')].flatMap((element) => [...(element.matches(selector) ? [element] : []), ...(element.shadowRoot ? all(selector, element.shadowRoot) : [])])
const box = (element) => {
  if (!element) return null
  const { left, top, width, height } = element.getBoundingClientRect()
  return { left, top, width, height }
}

Object.assign(globalThis, {
  all,
  box,
  middle: (selector) => { const { left, top, width, height } = box(all(selector)[0]); return [left + width / 2, top + height / 2] },
  icon: () => all('div').find(({ style }) => style.zIndex === '2147483647'),
})
