import { useLayoutEffect, useRef, useState } from 'preact/hooks'

import { changes, type Login, newLineId, toFields } from '../vault/login'
import { newPassword } from '../vault/maker'
import { hostOf } from '../vault/tidy'
import { useFill } from './fill'
import { type Item, useHere } from './here'
import type { Draft } from './host'
import { Field, Screen, Text, useWork } from './parts'
import { back } from './place'

/** What the person typed as the vault keeps it: whoever wants a thing gone empties its field. */
const tidied = ({ sites, lines, ...login }: Login): Login => ({
  ...Object.fromEntries(Object.entries(login).filter(([, value]) => value !== '')),
  sites: sites.map((site) => site.trim()).filter(Boolean).map((site) => (site.includes('://') ? site : `https://${site}`)),
  lines: lines.filter(({ name, value }) => name || value),
})

/** Without an `item` it makes a new login. */
export const Edit = ({ item }: { item?: Item }) => {
  const { host: { vault, page }, draft, keep, refresh, go } = useHere()
  const { fits, fill } = useFill()
  const { busy, said, run } = useWork()
  const form = useRef<HTMLFormElement>(null)
  const id = item?.id ?? null
  const [{ before, after }, show] = useState((): Draft => {
    if (draft?.id === id) return draft
    if (item) return { id, before: item.login, after: item.login }
    const start = { name: page && hostOf(page.origin), password: newPassword(), sites: [page?.origin ?? ''], lines: [] }
    return { id, before: { sites: [], lines: [] }, after: start }
  })
  const [makes, setMakes] = useState(!item)
  const [signs, setSigns] = useState(true)
  // fields that come later get the keyboard
  const [grows, setGrows] = useState(false)

  const set = (to: Partial<Login>) => {
    const next = { id, before, after: { ...after, ...to } }
    show(next)
    keep(next)
  }
  const grow = (to: Partial<Login>) => {
    setGrows(true)
    set(to)
  }
  // its password may be in use before anything else is typed
  useLayoutEffect(() => {
    if (!item) set({})
  }, [])

  const { password = '', sites, lines } = after
  const make = (length: number, withSigns: boolean) => {
    setMakes(true)
    setSigns(withSigns)
    set({ password: newPassword(length, withSigns) })
  }

  const login = tidied(after)
  const fills = fits(login)
  const save = async () => {
    const wrong = sites.findIndex((site) => tidied({ sites: [site], lines: [] }).sites.some((address) => !URL.canParse(address)))
    if (wrong >= 0) {
      form.current!.querySelectorAll<HTMLInputElement>('[inputmode=url]')[wrong]!.focus()
      return 'Not a website'
    }
    const saved = await vault.set(id, changes(before, login))
    keep()
    await refresh()
    if (fills && (await fill(saved, login, toFields(login)))) return
    if (item) back()
    else go(`login/${saved}`, true)
  }

  return (
    <Screen
      title={item ? 'Edit' : 'New login'}
      cancel={() => {
        keep()
        back()
      }}
      beside={<button class="main" form="edit" aria-disabled={busy}>{fills ? 'Save and fill' : 'Save'}</button>}
      foot={said && <p class="refusal" role="alert">{said}</p>}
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
              min={8}
              max={64}
              value={password.length}
              onInput={({ currentTarget }) => make(currentTarget.valueAsNumber, signs)}
            />
            <label class="check"><input type="checkbox" checked={signs} onChange={() => make(password.length, !signs)} />Signs</label>
          </div>
        )}
        {sites.map((site, at) => (
          <Field key={at} label="Website" inputmode="url" autocapitalize="off" value={site} set={(site) => set({ sites: sites.with(at, site) })} keyboard={grows} />
        ))}
        {after.code !== undefined && <Text label="Code" secret value={after.code} set={(code) => set({ code })} keyboard={grows} />}
        {after.notes !== undefined && <Text label="Note" value={after.notes} set={(notes) => set({ notes })} keyboard={grows} />}
        {lines.map((line, at) => {
          const change = (to: Partial<typeof line>) => set({ lines: lines.with(at, { ...line, ...to }) })
          return (
            <fieldset key={line.id}>
              <Field label="Name" value={line.name} set={(name) => change({ name })} keyboard={grows} />
              <Text
                label="Value"
                value={line.value}
                set={(value) => change({ value })}
                beside={<label class="check"><input type="checkbox" checked={line.hidden} onChange={() => change({ hidden: !line.hidden })} />Hidden</label>}
              />
            </fieldset>
          )
        })}
        <div class="more">
          <button type="button" class="quiet" onClick={() => grow({ sites: [...sites, ''] })}>+ Website</button>
          {after.code === undefined && <button type="button" class="quiet" onClick={() => grow({ code: '' })}>+ Code</button>}
          {after.notes === undefined && <button type="button" class="quiet" onClick={() => grow({ notes: '' })}>+ Note</button>}
          <button type="button" class="quiet" onClick={() => grow({ lines: [...lines, { id: newLineId(), name: '', value: '', hidden: false }] })}>+ Line</button>
        </div>
      </form>
    </Screen>
  )
}
