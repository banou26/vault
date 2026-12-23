import './style.css'

import type { FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { Edit } from './edit'
import { Context, FILE_WORDS, type Item, look, type Seen, type Status } from './here'
import type { Draft, Host } from './host'
import { List, ROWS } from './list'
import { Login } from './login'
import { Offer } from './offer'
import { Front } from './parts'
import { move, usePlace } from './place'
import { Deleted, Import, MainPassword, Ready, Settings } from './settings'
import { Create, Damaged, Open, Start, Unlock } from './start'
import { Other, Sync } from './sync'

/** All that the popup shows itself. */
const IN_POPUP = ['', 'login', 'edit']
const PLACES: Record<string, FunctionComponent> = {
  settings: Settings,
  sync: Sync,
  other: Other,
  password: MainPassword,
  import: Import,
  deleted: Deleted,
  ready: Ready,
}

const NOTHING: { status: Status, items: Item[] } = { status: { vault: false, open: false, shared: false, unsent: false, last: undefined }, items: [] }

/** All screens, the same in the popup, the extension's tab and the website. `host` has what differs. */
export const App = ({ host }: { host: Host }) => {
  const place = usePlace()
  const [seen, setSeen] = useState<Seen>()
  const [draft, setDraft] = useState<Draft>()
  const [offer, setOffer] = useState(host.page?.offer)
  const list = useRef({ query: '', rows: ROWS, top: 0 })
  const looks = useRef({ begun: 0, shown: 0 })

  const refresh = async () => {
    const mine = (looks.current.begun += 1)
    const next = await look(host.vault)
    // a slow answer never takes the place of a newer one
    if (mine < looks.current.shown) return
    looks.current.shown = mine
    if (typeof next === 'string' || !next.status.open) list.current = { query: '', rows: ROWS, top: 0 }
    setSeen(next)
  }
  const go = (to: string, replace = false) => {
    if (host.openTab && !IN_POPUP.includes(to.split('/')[0]!)) host.openTab(`#${to}`)
    else move(to, replace)
  }
  const keep = (draft?: Draft) => {
    setDraft(draft)
    host.draft.write(draft)
  }

  useEffect(() => {
    // an edit goes on where the popup closed on it
    host.draft.read().then((draft) => {
      setDraft(draft)
      if (draft && !place) move(`edit/${draft.id}`)
      return refresh()
    })
    return host.listen(refresh)
  }, [])
  if (!seen) return null

  const { status, items } = typeof seen === 'string' ? NOTHING : seen
  const name = place.split('/')[0]!
  const id = place.slice(name.length + 1)
  const item = items.find((item) => item.id === id)
  const Place = PLACES[name] ?? List
  const screen =
    seen === 'newer' ? <Front><p>{FILE_WORDS.newer}</p></Front>
    : seen === 'damaged' ? <Damaged />
    : !status.vault ? (name === 'create' ? <Create /> : name === 'open' ? <Open /> : <Start />)
    : !status.open ? <Unlock />
    : offer ? <Offer done={() => setOffer(undefined)} />
    : name === 'login' && item && !item.deleted ? <Login key={id} item={item} />
    : name === 'edit' && id && !item?.deleted ? <Edit key={id} id={id} item={item} />
    : <Place />
  return (
    <Context.Provider value={{ host, status, items, refresh, go, draft, keep, list }}>
      {/* some browsers send what stands in a field to a website that checks the spelling */}
      <div class={host.openTab ? 'app popup' : 'app'} spellcheck={false}>{screen}</div>
    </Context.Provider>
  )
}
