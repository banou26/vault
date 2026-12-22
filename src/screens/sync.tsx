import { useEffect, useState } from 'preact/hooks'

import { countOf, type Item, toItem, useHere, whyOf, WORDS } from './here'
import { lineOf } from './line'
import { Ask, Field, Form, Screen } from './parts'
import { back } from './place'

/** Syncs when it shows and each time the person comes back to this window. */
const useLine = () => {
  const { host, status, refresh, go } = useHere()
  const { vault, signIn } = host
  const { shared, last } = status
  const [now, setNow] = useState<'runs' | 'failed'>()
  const run = async (work: () => Promise<unknown>) => {
    setNow('runs')
    const failed = await work().then(() => undefined, () => 'failed' as const)
    await refresh()
    setNow(failed)
  }

  useEffect(() => {
    const sync = () => {
      if (shared && document.visibilityState === 'visible') run(() => vault.sync())
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [shared])

  const { text, button, does } = lineOf(status, now)
  const connect = () => run(async () => (await signIn()) && vault.sync())
  const press = {
    sync: () => run(() => vault.sync()),
    'sign in': connect,
    replace: () => run(() => vault.replace(last!.version)),
    first: () => go('sync'),
    other: () => go('other'),
  }
  return { text, button, press: does && press[does], connect, runs: now === 'runs' }
}

/** `said` stands there instead when something else went wrong. */
export const Line = ({ said }: { said?: string }) => {
  const { text, button, press, runs } = useLine()
  return (
    <footer class="line">
      <span role="status">{said ?? text}</span>
      {button && <button type="button" class="quiet" aria-disabled={runs} onClick={press}>{button}</button>}
    </footer>
  )
}

/** FKN's own page for it. */
const RECOVERY = 'https://fkn.app/account/security/encryption'

export const Sync = () => {
  const { shared } = useHere().status
  const { text, button, press, connect, runs } = useLine()
  const [name, act] = button === 'Sync' ? ['Sign in to FKN', connect] : [button, press]
  return (
    <Screen title="Sync" back={back}>
      <div class="stack">
        <p role="status">{text || WORDS.empty}</p>
        {name && <button type="button" class="main" aria-disabled={runs} onClick={act}>{name}</button>}
        {shared && <a class="button" href={RECOVERY} target="_blank" rel="noreferrer">Save a recovery code for FKN</a>}
        <button type="button" class={name ? undefined : 'main'} onClick={() => back()}>{shared ? 'Done' : 'Not now'}</button>
      </div>
    </Screen>
  )
}

/** Another vault is in the account. Whoever made it can read all that comes into it, so the person sees what is there before they add theirs. */
export const Other = () => {
  const { host: { vault }, status, refresh, go } = useHere()
  const [password, setPassword] = useState('')
  const [found, setFound] = useState<{ version: string, items: Item[] }>()
  const [replaces, setReplaces] = useState(false)
  const look = async () => {
    const { version, logins } = await vault.other(password)
    setFound({ version, items: logins.filter(({ deleted }) => !deleted).map(toItem) })
  }
  const done = async () => {
    await refresh()
    go('', true)
  }
  return (
    <Screen title="Another vault" back={back}>
      {!found && (
        <Form button="Open" send={look}>
          <Field label="Its main password" type="password" autocomplete="current-password" value={password} set={setPassword} keyboard />
        </Form>
      )}
      {found && (
        <Form
          button="Put both together"
          send={async () => {
            try {
              await vault.join(password, found.version)
            } catch (error) {
              if (whyOf(error) !== 'other') throw error
              await look()
              return 'It was just changed'
            }
            await done()
          }}
        >
          <p>{countOf(found.items)}</p>
          <ul class="names">{found.items.map(({ id, name }) => <li key={id}>{name}</li>)}</ul>
        </Form>
      )}
      <div class="stack"><button type="button" onClick={() => setReplaces(true)}>Replace it</button></div>
      {replaces && (
        <Ask
          text="The other vault will be gone."
          button="Replace it"
          act={async () => {
            // without a version it would only look again
            await vault.replace(found?.version ?? (status.last?.state === 'other' ? status.last.version : undefined))
            await done()
          }}
          close={() => setReplaces(false)}
        />
      )}
    </Screen>
  )
}
