import { useLayoutEffect, useRef, useState } from 'preact/hooks'

import { changes, type Login, newLineId, toFields } from '../vault/login'
import { newPassword } from '../vault/maker'
import { addressOf, hostOf } from '../vault/tidy'
import { useFill } from './fill'
import { type Item, useHere } from './here'
import type { Draft } from './host'
import { Field, Screen, Text, useWork } from './parts'
import { back } from './place'

const SHORTEST = 8

/** What the person typed as the vault keeps it: whoever wants a thing gone empties its field. */
const tidied = ({ sites, lines, ...login }: Login): Login => ({
  ...Object.fromEntries(Object.entries(login).filter(([, value]) => value !== '')),
  sites: sites.map((site) => site.trim()).filter(Boolean).map(addressOf),
  lines: lines.filter(({ name, value }) => name || value),
})

/** Without an `item` it makes a new login. */
export const Edit = ({ id, item }: { id: string, item?: Item }) => {
  const { host: { vault, page }, draft, keep, refresh, go } = useHere()
  const { fits, fill } = useFill()
  const { busy, said, run } = useWork()
  const form = useRef<HTMLFormElement>(null)
  const [{ before, after }, show] = useState((): Draft[number] => {
    const start = item?.login ?? { name: page && hostOf(page.origin), password: newPassword(), sites: [page?.origin ?? ''], lines: [] }
    return draft.find((one) => one.id === id) ?? { id, before: start, after: start }
  })
  /** From before the edit, also once that is saved: a page can ask for the old password and the new one. */
  const [old] = useState(item?.login.password ?? '')
  const [makes, setMakes] = useState(!item)
  const [signs, setSigns] = useState(true)
  // fields that come later get the keyboard
  const [grows, setGrows] = useState(false)
  /** Which of the sites is no address. */
  const [wrong, setWrong] = useState(-1)

  const set = (to: Partial<Login>) => {
    const next = { id, before, after: { ...after, ...to }, origin: page?.origin }
    show(next)
    keep(id, next)
    setWrong(-1)
  }
  const plus = (name: string, to: Partial<Login>) => {
    const grow = () => {
      setGrows(true)
      set(to)
    }
    return <button type="button" class="quiet" onClick={grow}>+ {name}</button>
  }
  // its password may be in use before anything else is typed
  useLayoutEffect(() => {
    if (!item) set({})
  }, [])

  const { password = '', sites, lines } = after
  const make = (length: number, withSigns: boolean) => {
    setMakes(true)
    setSigns(withSigns)
    // not as short as what somebody left in the field
    set({ password: newPassword(length < SHORTEST ? 20 : length, withSigns) })
  }

  const login = tidied(after)
  const fills = fits(login)
  const save = async () => {
    const wrong = sites.findIndex((site) => site.trim() && !hostOf(addressOf(site.trim())))
    if (wrong >= 0) {
      form.current!.querySelectorAll<HTMLInputElement>('[inputmode=url]')[wrong]!.focus()
      return setWrong(wrong)
    }
    await vault.set(id, item ? changes(before, login) : toFields(login))
    await keep(id)
    await refresh()
    if (fills) {
      if (await fill(id, login, toFields(login), old)) return
      show({ id, before: login, after })
      return 'Not filled'
    }
    if (item) back()
    else go(`login/${id}`, true)
  }

  return (
    <Screen
      title={item ? 'Edit' : 'New login'}
      cancel={async () => {
        await keep(id)
        back()
      }}
      beside={<button class="main" form="edit" aria-disabled={busy}>{fills ? 'Save and fill' : 'Save'}</button>}
      said={said}
    >
      <form
        id="edit"
        ref={form}
        autocomplete="off"
        onSubmit={(event) => {
          event.preventDefault()
          run(save)
        }}
      >
        <Field label="Name" value={after.name ?? ''} set={(name) => set({ name })} keyboard={!item && !page} />
        <Field label="Username" autocapitalize="off" value={after.username ?? ''} set={(username) => set({ username })} keyboard={!item && !!page} />
        <Text
          label="Password"
          secret
          value={password}
          set={(password) => set({ password })}
          beside={<button type="button" class="quiet" onClick={() => make(makes ? password.length : 20, signs)}>New</button>}
        />
        {makes && (
          <div class="maker">
            <output>{password.length}</output>
            <input
              type="range"
              aria-label="Length"
              min={SHORTEST}
              max={64}
              value={password.length}
              onInput={({ currentTarget }) => make(currentTarget.valueAsNumber, signs)}
            />
            <label class="check"><input type="checkbox" checked={signs} onChange={() => make(password.length, !signs)} />Signs</label>
          </div>
        )}
        {sites.map((site, at) => (
          <Field
            key={at}
            label="Website"
            beside={at === wrong && <span class="refusal" role="alert">Not a website</span>}
            inputmode="url"
            autocapitalize="off"
            value={site}
            set={(site) => set({ sites: sites.with(at, site) })}
            keyboard={grows}
          />
        ))}
        {after.code !== undefined && <Text label="Code" secret value={after.code} set={(code) => set({ code })} keyboard={grows} />}
        {after.notes !== undefined && <Text label="Note" value={after.notes} set={(notes) => set({ notes })} keyboard={grows} />}
        {lines.map((line, at) => {
          const change = (to: Partial<typeof line>) => set({ lines: lines.with(at, { ...line, ...to }) })
          const hides = <input type="checkbox" checked={line.hidden} onChange={() => change({ hidden: !line.hidden })} />
          return (
            <fieldset key={line.id}>
              <Field label="Name" value={line.name} set={(name) => change({ name })} keyboard={grows} />
              <Text label="Value" value={line.value} set={(value) => change({ value })} beside={<label class="check">{hides}Hidden</label>} />
            </fieldset>
          )
        })}
        <div class="more">
          {plus('Website', { sites: [...sites, ''] })}
          {after.code === undefined && plus('Code', { code: '' })}
          {after.notes === undefined && plus('Note', { notes: '' })}
          {plus('Line', { lines: [...lines, { id: newLineId(), name: '', value: '', hidden: false }] })}
        </div>
      </form>
    </Screen>
  )
}
