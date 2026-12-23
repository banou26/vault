import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'

import { newId } from '../vault/login'
import { useFill } from './fill'
import { type Item, plain, useHere } from './here'
import { Copy, Icon } from './parts'
import { Line } from './sync'

/** More than any screen shows. The next ones come when somebody scrolls that far. All 3,000 at once would hold up a letter in the search for 0.2 s. */
export const ROWS = 100

const GROUPS = ['here', 'near', 'other'] as const

export const List = () => {
  const { host: { page }, items, list, draft, go } = useHere()
  const { group, fits, fill } = useFill()
  const [{ query, rows }, show] = useState(list.current)
  const [said, say] = useState<string>()
  const search = useRef<HTMLInputElement>(null)
  const main = useRef<HTMLElement>(null)
  const change = (to: Partial<typeof list.current>) => show((list.current = { ...list.current, ...to }))

  useLayoutEffect(() => {
    main.current!.scrollTop = list.current.top
    // on a phone that would put a keyboard over half of the list
    if (!matchMedia('(hover: hover)').matches) return
    search.current!.focus()
    search.current!.select()
  }, [])

  const all = useMemo(() => items.filter(({ deleted }) => !deleted).map((item) => ({ item, group: group(item.login) })), [items])
  const start = plain(query)
  const words = start.split(/\s+/)
  const found = all.filter(({ item }) => words.every((word) => item.text.includes(word)))
  // a name that begins like that is meant more often than one with it in the middle
  const sorted = GROUPS.flatMap((one) =>
    [true, false].flatMap((first) => found.filter(({ item, group }) => group === one && item.text.startsWith(start) === first)),
  )
  const shown = sorted.slice(0, rows)
  /** What Enter takes from the search: nothing of another address, and nothing that nobody asked for. */
  const chosen = shown[0]?.group === 'here' || (query && shown[0]?.group === 'other') ? shown[0].item : undefined

  const press = async ({ id, login, fields }: Item) => {
    if (!fits(login)) go(`login/${id}`)
    else if (!(await fill(id, login, fields))) say('Not filled')
  }

  /** Goes on with a new login that was left unfinished here. */
  const add = () => {
    const left = draft.findLast(({ id, origin }) => origin === page?.origin && !items.some((item) => item.id === id))
    go(`edit/${left?.id ?? newId()}`)
  }

  /** The arrows move through the rows, and what somebody types always goes to the search. */
  const walk = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (event.isComposing) return
    if (step) {
      event.preventDefault()
      const lines = [...main.current!.querySelectorAll('li')]
      const at = lines.findIndex((line) => line.contains(document.activeElement))
      const next = at < 0 && chosen && step > 0 ? 1 : at + step
      ;(next < 0 ? search.current : lines[next]?.querySelector('button'))?.focus()
    } else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) search.current!.focus()
  }

  const titles = { here: page && new URL(page.origin).host, near: 'Other addresses', other: page && 'All' }
  return (
    <>
      <header onKeyDown={walk}>
        <h1 class="unseen">Vault</h1>
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            if (chosen) press(chosen)
          }}
        >
          <input
            type="search"
            ref={search}
            aria-label="Search"
            aria-describedby="chosen"
            placeholder="Search"
            autocomplete="off"
            value={query}
            onInput={({ currentTarget }) => {
              main.current!.scrollTop = 0
              change({ query: currentTarget.value, rows: ROWS })
            }}
          />
          {/* the row that is lit, for those who only hear it */}
          <span id="chosen" class="unseen" aria-live="polite">
            {chosen ? [chosen.name, chosen.login.username].join(' ') : query && !found.length && 'Nothing found'}
          </span>
        </form>
        <button type="button" class="icon" aria-label="New login" onClick={add}><Icon of="plus" /></button>
        <button type="button" class="icon" aria-label="Settings" onClick={() => go('settings')}><Icon of="settings" /></button>
      </header>
      <main
        ref={main}
        onKeyDown={walk}
        onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
          list.current.top = scrollTop
          if (rows < found.length && scrollHeight - scrollTop < 3 * clientHeight) change({ rows: rows + ROWS })
        }}
      >
        {GROUPS.map((one) => {
          const inside = shown.filter(({ group }) => group === one)
          return inside.length > 0 && (
            <section key={one}>
              {titles[one] && <h2>{titles[one]}</h2>}
              <ul>
                {inside.map(({ item }) => (
                  <Row key={item.id} item={item} chosen={item === chosen} near={one === 'near'} press={() => press(item)} />
                ))}
              </ul>
            </section>
          )
        })}
        {!all.length && (
          <div class="stack none">
            <p>No logins yet</p>
            <button type="button" onClick={() => go('import')}>Import</button>
          </div>
        )}
        {all.length > 0 && !found.length && <p class="none">Nothing found</p>}
      </main>
      <Line said={said} />
    </>
  )
}

const Row = ({ item: { id, name, login }, chosen, near, press }: { item: Item, chosen: boolean, near: boolean, press: () => void }) => {
  const { host: { page }, go } = useHere()
  const host = near && URL.parse(login.sites.find(page!.isNear)!)?.host
  return (
    <li class={chosen ? 'chosen' : undefined}>
      <button type="button" class="row" onClick={press}>
        <b>{name}</b>
        <span>{[host, login.username].filter(Boolean).join(', ')}</span>
      </button>
      {login.password && <Copy text={login.password} of={name} />}
      {/* where a press fills, this is the way to see the login */}
      {!!page?.kinds.length && (
        <button type="button" class="icon" aria-label={`Show ${name}`} onClick={() => go(`login/${id}`)}><Icon of="next" /></button>
      )}
    </li>
  )
}
