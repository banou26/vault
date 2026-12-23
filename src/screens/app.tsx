import './style.css'

import type { FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { Edit } from './edit'
import { Context, FILE_WORDS, look, type Seen } from './here'
import type { Draft, Host } from './host'
import { List, ROWS } from './list'
import { Login } from './login'
import { Offer } from './offer'
import { Front } from './parts'
import { move, usePlace } from './place'
import { Deleted, Import, MainPassword, Ready, Settings } from './settings'
import { Agree, Create, Damaged, Open, Start, Unlock } from './start'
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

/** All screens, the same in the popup, the extension's tab and the website. `host` has what differs. */
export const App = ({ host }: { host: Host }) => {
  const place = usePlace()
  const [seen, setSeen] = useState<Seen>()
  const [isStuck, setStuck] = useState(false)
  const [agreed, setAgreed] = useState(!host.steps)
  const [draft, setDraft] = useState<Draft>([])
  const [offer, setOffer] = useState(host.page?.offer)
  const list = useRef({ query: '', rows: ROWS, top: 0 })
  const looks = useRef({ begun: 0, shown: 0, wasOpen: false })

  const refresh = async () => {
    const mine = (looks.current.begun += 1)
    const next = await look(host.vault, () => setStuck(true))
    // the edits that are not finished are locked with the vault
    const begun = (next.status.open && !looks.current.wasOpen && (await host.draft.read())) || []
    // a slow answer never takes the place of a newer one
    if (mine < looks.current.shown) return
    looks.current.shown = mine
    if (next.status.open && !looks.current.wasOpen) {
      looks.current.wasOpen = true
      setDraft(begun)
      // an edit goes on where the popup closed on it
      const last = begun.findLast(({ origin }) => origin === host.page?.origin)
      if (last && !place) move(`edit/${last.id}`)
    }
    if (!next.status.open) list.current = { query: '', rows: ROWS, top: 0 }
    // or the next vault on this device would show them
    if (!next.status.vault) {
      setDraft([])
      host.draft.write()
    }
    setSeen(next)
  }
  const go = (to: string, replace = false) => {
    if (host.openTab && !IN_POPUP.includes(to.split('/')[0]!)) host.openTab(`#${to}`)
    else move(to, replace)
  }
  const keep = async (id: string, edit?: Draft[number]) => {
    // another window may have left one there meanwhile
    const others = ((await host.draft.read()) ?? []).filter((one) => one.id !== id)
    const next = edit ? [...others, edit] : others
    setDraft(next)
    await host.draft.write(next)
  }

  useEffect(() => {
    refresh()
    return host.listen(refresh)
  }, [])
  const shape = host.openTab ? 'app popup' : 'app'
  if (!seen) return isStuck ? <div class={shape}><Front><p>Vault cannot use this browser's storage</p></Front></div> : null

  const { status, items, why } = seen
  const name = place.split('/')[0]!
  const id = place.slice(name.length + 1)
  const item = items.find((item) => item.id === id)
  const Place = PLACES[name] ?? List
  const screen =
    why === 'newer' ? <Front><p>{FILE_WORDS.newer}</p></Front>
    : why === 'damaged' ? <Damaged />
    : !status.vault ? (!agreed ? <Agree agree={() => setAgreed(true)} /> : name === 'create' ? <Create /> : name === 'open' ? <Open /> : <Start />)
    : !status.open ? <Unlock />
    : offer ? <Offer done={() => setOffer(undefined)} />
    : name === 'login' && item && !item.deleted ? <Login key={id} item={item} />
    : name === 'edit' && id && (!item?.deleted || draft.some((one) => one.id === id)) ? <Edit key={id} id={id} item={item} />
    : <Place />
  return (
    <Context.Provider value={{ host, status, items, refresh, go, draft, keep, list }}>
      {/* some browsers send what stands in a field to a website that checks the spelling */}
      <div class={shape} spellcheck={false}>{screen}</div>
    </Context.Provider>
  )
}
