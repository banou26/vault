import { useEffect, useState } from 'preact/hooks'

import { countOf, type Item, toItem, useHere, whyOf, WORDS } from './here'
import { lineOf } from './line'
import { Ask, Field, Form, Screen, useWork } from './parts'
import { back } from './place'

/** Syncs when it shows and each time the person comes back to this window. */
const useLine = () => {
  const { host: { vault, signIn, erases }, status, refresh, go } = useHere()
  const { shared, last } = status
  const { busy, said, say, run } = useWork()
  /** Nobody pressed for this one, and it can take half a minute. So it holds no button back. */
  const [syncs, setSyncs] = useState(false)

  useEffect(() => {
    const sync = async () => {
      if (!shared || document.visibilityState !== 'visible') return
      setSyncs(true)
      const wrong = await vault.sync().then(() => undefined, () => 'Not saved')
      await refresh()
      say(wrong)
      setSyncs(false)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [shared])

  const act = (work: () => Promise<unknown>) => () => run(async () => void (await work().finally(refresh)))
  const connect = act(async () => (await signIn()) && vault.sync())
  const press = {
    sync: act(vault.sync),
    'sign in': connect,
    replace: act(() => vault.replace(last!.version, last!.account)),
    first: () => go('sync'),
    other: () => go('other'),
  }
  // after something went wrong there is always a button to press once more
  const { text, button = said && 'Try again', does = 'sync' } = lineOf(status, busy || syncs, erases)
  return { text: said ?? text, button, press: press[does], connect, busy }
}

/** `said` stands there instead when something else went wrong. */
export const Line = ({ said }: { said?: string }) => {
  const { text, button, press, busy } = useLine()
  return (
    <footer class="line">
      <span role="status">{said ?? text}</span>
      {button && <button type="button" class="quiet" aria-disabled={busy} onClick={press}>{button}</button>}
    </footer>
  )
}

/** FKN's own page for it. */
const RECOVERY = 'https://fkn.app/account/security/encryption'

export const Sync = () => {
  const { shared } = useHere().status
  const { text, button, press, connect, busy } = useLine()
  const [name, act] = button === 'Sync' ? ['Sign in to FKN', connect] : [button, press]
  return (
    <Screen title="Sync" back={back}>
      <div class="stack">
        <p role="status">{text || WORDS.empty}</p>
        {name && <button type="button" class="main" aria-disabled={busy} onClick={act}>{name}</button>}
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
          <p>Then its main password opens both.</p>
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
