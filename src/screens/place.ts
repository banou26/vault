import { useLayoutEffect, useState } from 'preact/hooks'

import { newId } from '../vault/login'

/**
 * Where the entries of the browser's history lead, such as `login/<id>`. A browser writes its addresses and their states to the disk, and the id of an
 * imported login can be guessed from its site and username. So neither has an id in it, and after a reload the list shows.
 */
const places = new Map<string, string>()
const now = () => places.get(history.state?.key) ?? location.hash.slice(1)

/** Where the person is. The browser's own way back works. */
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
  const key = newId()
  places.set(key, place)
  history[replace ? 'replaceState' : 'pushState']({ key, ours: !replace || history.state?.ours }, '', `#${place.split('/')[0]}`)
  dispatchEvent(new PopStateEvent('popstate'))
}

/** To the screen before, or to `parent` for somebody who came by the address itself. */
export const back = (parent = '') => (history.state?.ours ? history.back() : move(parent, true))
