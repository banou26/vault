import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'

import { toBitwarden } from '../vault/bitwarden'
import type { Bytes } from '../vault/file'
import { readExport } from '../vault/import'
import type { Fields } from '../vault/items'
import { countOf, FILE_WORDS, type Item, useHere, whyOf } from './here'
import type { Host, Settings as Choices } from './host'
import { lineOf } from './line'
import { Ask, Choose, download, Field, Form, Icon, Refusal, Screen, useWork } from './parts'
import { forgetPasskey, makePasskey } from './passkey'
import { back } from './place'
import { NewPassword, Remove } from './start'

/** Such as `2026-12-22`, which is how Sweden writes a day. */
const today = () => new Date().toLocaleDateString('sv')
const up = () => back('settings')

const Go = ({ to, children }: { to: string, children: ComponentChildren }) => {
  const { go } = useHere()
  return <li><button type="button" onClick={() => go(to)}>{children}<Icon of="next" /></button></li>
}

const Switch = ({ name, isOn, turn }: { name: string, isOn: boolean, turn: () => void }) => (
  <li><label>{name}<input type="checkbox" role="switch" checked={isOn} onChange={turn} /></label></li>
)

export const Settings = () => {
  const { host, status, items, refresh } = useHere()
  const { vault, steps } = host
  const { said, run } = useWork()
  // apart from the rest, since the browser can ask for minutes, and the vault has to lock meanwhile
  const passkey = useWork()
  const [choices, setChoices] = useState<Choices>()
  const [asks, setAsks] = useState<'export' | 'remove'>()
  const read = async () => setChoices(await host.settings.read())
  useEffect(() => void read(), [])
  if (!choices) return <Screen title="Settings" back={back}>{null}</Screen>

  const write = (change: Partial<Choices>) => run(() => host.settings.write(change).finally(read))
  const save = async () => download(`vault-${today()}.vault`, (await vault.backup())!)
  const lock = async () => {
    await vault.lock()
    await refresh()
  }
  const turnPasskey = async () => {
    if (status.passkey) {
      await vault.dropPasskey()
      forgetPasskey(status.passkey.id)
    } else {
      const made = await makePasskey()
      if (made === 'cannot') return 'This passkey cannot open the vault. Try another one.'
      if (made) await vault.keepPasskey(made)
    }
    await refresh()
  }
  const deleted = items.filter(({ deleted }) => deleted).length
  return (
    <Screen title="Settings" back={back} said={passkey.said ?? said}>
      <ul class="settings">
        <Go to="sync">Sync<span>{lineOf(status).text}</span></Go>
        <Go to="password">Main password</Go>
        <Switch name="Unlock with a passkey" isOn={!!status.passkey} turn={() => passkey.run(turnPasskey)} />
        <li>
          <label>
            Lock after
            <select
              value={choices.lockAfter ?? ''}
              onChange={({ currentTarget: { value } }) => write({ lockAfter: value ? Number(value) : undefined })}
            >
              <option value="">{steps ? 'Browser closes' : 'Vault closes'}</option>
              <option value="15">15 minutes</option>
              <option value="60">1 hour</option>
              <option value="240">4 hours</option>
            </select>
            <Icon of="next" />
          </label>
        </li>
        <li><button type="button" onClick={() => run(lock)}>Lock now</button></li>
        {steps && (
          <>
            <Switch name="Icon in login fields" isOn={choices.icon} turn={() => write({ icon: !choices.icon })} />
            <Switch name="Offer to save" isOn={choices.offers} turn={() => write({ offers: !choices.offers })} />
            {choices.never.map((site) => {
              const name = site.replace(/^https?:\/\//, '')
              const remove = () => write({ never: choices.never.filter((other) => other !== site) })
              return (
                <li key={site}>
                  <div>Never on {name}</div>
                  <button type="button" class="quiet" onClick={remove}>Remove<span class="unseen"> {name}</span></button>
                </li>
              )
            })}
          </>
        )}
      </ul>
      <ul class="settings">
        <Go to="import">Import</Go>
        <li><button type="button" onClick={() => setAsks('export')}>Export</button></li>
        <li><button type="button" onClick={() => run(save)}>Save a backup</button></li>
        <Go to="deleted">Deleted{deleted > 0 && <span>{deleted}</span>}</Go>
        <li><button type="button" onClick={() => setAsks('remove')}>Remove from this device</button></li>
      </ul>
      {asks === 'export' && (
        <Ask
          text="This file is not locked."
          button="Export"
          act={async () => download(`vault-${today()}.json`, toBitwarden(await vault.list()))}
          close={() => setAsks(undefined)}
        />
      )}
      {asks === 'remove' && <Remove close={() => setAsks(undefined)} />}
    </Screen>
  )
}

export const MainPassword = () => {
  const { host: { vault }, refresh } = useHere()
  const save = async (password: string) => {
    await vault.changePassword(password)
    await refresh()
    up()
  }
  return <Screen title="Main password" back={up}><NewPassword button="Save" save={save} /></Screen>
}

export const Import = () => {
  const { host: { vault }, refresh } = useHere()
  const { said, run } = useWork(FILE_WORDS)
  const [file, setFile] = useState<Bytes>()
  const [asks, setAsks] = useState(false)
  const [password, setPassword] = useState('')
  const [found, setFound] = useState<Record<string, Fields> | 'backup'>()
  const [isDone, setDone] = useState(false)

  const open = async (file: Bytes, password?: string) => {
    setFile(file)
    try {
      const inside = await readExport(file, password)
      if (inside === 'account') return 'This file only opens in Bitwarden. Export it again with a password.'
      setAsks(false)
      setFound(inside)
    } catch (error) {
      if (whyOf(error) !== 'password' || password !== undefined) throw error
      setAsks(true)
    }
  }
  const take = async () => {
    if (found === 'backup') {
      try {
        await vault.bringBack(file!, asks ? password : undefined)
      } catch (error) {
        if (whyOf(error) !== 'other') throw error
        // a backup of another vault, which has a main password of its own
        return setAsks(true)
      }
    } else await vault.add(found!)
    await refresh()
    setDone(true)
  }

  return (
    <Screen title="Import" back={up}>
      {isDone ? (
        <div class="stack">
          {found !== 'backup' && <p>Now delete the file</p>}
          <button type="button" class="main" onClick={up}>Done</button>
        </div>
      ) : found || asks ? (
        <Form button={found ? 'Import' : 'Open'} words={FILE_WORDS} send={found ? take : () => open(file!, password)}>
          {asks && <Field label="Its password" type="password" autocomplete="current-password" value={password} set={setPassword} keyboard />}
          {found && !asks && <p>{found === 'backup' ? 'A backup' : countOf(Object.values(found).map((fields) => ({ fields })))}</p>}
        </Form>
      ) : (
        <div class="stack">
          <Choose button="Choose a file" take={(file) => run(() => open(file))} />
          <Refusal>{said}</Refusal>
        </div>
      )}
    </Screen>
  )
}

export const Deleted = () => {
  const { host: { vault }, items, refresh } = useHere()
  const { said, run } = useWork()
  const [erases, setErases] = useState<Item>()
  const deleted = items.filter(({ deleted }) => deleted)
  const change = async (work: Promise<unknown>) => {
    await work
    await refresh()
  }
  const restore = (id: string) => run(() => change(vault.restore(id)))
  return (
    <Screen title="Deleted" back={up} said={said}>
      {!deleted.length && <p class="none">Nothing deleted</p>}
      <ul>
        {deleted.map((item) => (
          <li key={item.id}>
            <div class="row"><b>{item.name}</b><span>{item.login.username}</span></div>
            <button type="button" class="quiet" onClick={() => restore(item.id)}>Restore<span class="unseen"> {item.name}</span></button>
            <button type="button" class="quiet" onClick={() => setErases(item)}>Erase<span class="unseen"> {item.name}</span></button>
          </li>
        ))}
      </ul>
      {erases && <Ask text="This cannot be undone." button="Erase" act={() => change(vault.erase(erases.id))} close={() => setErases(undefined)} />}
    </Screen>
  )
}

/** The end of setup in the extension's tab. */
export const Ready = () => {
  const { host, status, go } = useHere()
  const { said, run } = useWork()
  const [steps, setSteps] = useState<Awaited<ReturnType<NonNullable<Host['steps']>>>>([])
  // some of them are done in the browser's own windows, which tell nobody
  useEffect(() => {
    const look = () => host.steps?.().then(setSteps)
    look()
    const timer = setInterval(look, 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <Screen title="Vault">
      <ul class="settings">
        {steps.map(({ name, start }) => (
          <li key={name}>{start ? <button type="button" onClick={() => run(start)}>{name}<Icon of="next" /></button> : <div>{name}</div>}</li>
        ))}
        <Go to="import">Import</Go>
        {!status.shared && <Go to="sync">Sync</Go>}
      </ul>
      <div class="stack">
        <Refusal>{said}</Refusal>
        <button type="button" class="main" onClick={() => go('')}>Done</button>
      </div>
    </Screen>
  )
}
