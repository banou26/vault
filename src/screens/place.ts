import { useLayoutEffect, useState } from 'preact/hooks'

const now = () => location.hash.slice(1)

/** Where the person is, such as `login/<id>`. It stands in the address, so that the browser's own way back works. Nothing else of the vault does. */
export const usePlace = () => {
  const [place, setPlace] = useState(now)
  // at once: a plain effect runs later, and a move before that would be lost
  useLayoutEffect(() => {
    const moved = () => setPlace(now())
    addEventListener('popstate', moved)
    return () => removeEventListener('popstate', moved)
  }, [])
  return place
}

/** `replace` leaves no way back to the place before. */
export const move = (place: string, replace = false) => {
  history[replace ? 'replaceState' : 'pushState']({ ours: !replace || history.state?.ours }, '', `#${place}`)
  dispatchEvent(new PopStateEvent('popstate'))
}

/** To the screen before, or to `parent` for somebody who came by the address itself. */
export const back = (parent = '') => (history.state?.ours ? history.back() : move(parent, true))
